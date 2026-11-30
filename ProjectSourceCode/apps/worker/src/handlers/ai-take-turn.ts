import { adjustmentDelta, legalOrders, validateOrders } from '@diplomacy/adjudicator';
import {
  AI_MEMORY_MAX_CHARS,
  type AiTurnAnswer,
  buildTurnRequest,
  describeOrder,
  isTurnAnswer,
  type LlmClient,
  LlmRateLimitError,
  retryTurnRequest,
  type StructuredRequest,
  type TurnContext,
} from '@diplomacy/ai';
import { gameRoom } from '@diplomacy/contracts';
import {
  aiMemory,
  type DbClient,
  type DbTransaction,
  games,
  messages,
  type OrderRow,
  orders,
  phaseReadiness,
  type PhaseRow,
  phases,
  type PlayerRow,
  players,
} from '@diplomacy/db';
import {
  type BoardState,
  CLASSIC_PROVINCES,
  type Order,
  type Power,
  PROVINCE_CODES,
  type ProvinceCode,
} from '@diplomacy/game-types';
import {
  type AiTurnJobData,
  type ClockChange,
  ensureResolution,
  liveTrigger,
  type PhaseClockQueue,
  planClockChange,
  readinessCounts,
  type ReadinessSummary,
  type ResolveTrigger,
  summarizeReadiness,
  swapResolution,
  triggerDelayMs,
} from '@diplomacy/queues';
import type { Job } from 'bullmq';
import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';

import { TokenBudgetExceededError } from '../ai/budget.js';
import type { DiplomacyEmitter } from '../emitter.js';
import { logger } from '../log.js';

// LLM answers tried per turn before the AI falls back to phase defaults (DESIGN_DOC §11).
export const AI_TURN_ATTEMPTS = 3;

// The most recent messages the AI reads, each cut to a length that keeps the prompt small.
const CHAT_MESSAGES = 30;
const CHAT_MESSAGE_CHARS = 500;

export interface AiTurnDeps {
  db: DbClient;
  // Null when AI is disabled: every turn takes the phase defaults.
  llm: LlmClient | null;
  clock: PhaseClockQueue;
  emitter: DiplomacyEmitter;
}

interface Turn {
  readonly seat: PlayerRow;
  readonly power: Power;
  readonly board: BoardState;
  readonly context: TurnContext;
  // Each legal order by the text the model sees and answers with.
  readonly legal: ReadonlyMap<string, Order>;
}

interface Decision {
  readonly orders: Order[];
  readonly memory: string;
  // Where the orders came from; anything but `llm` means the phase defaults stand in.
  readonly source: 'llm' | 'disabled' | 'budget' | 'fallback' | 'nothing to order';
  readonly attempts: number;
}

interface PendingClock {
  readonly phase: PhaseRow;
  readonly change: ClockChange;
  readonly previousGen: number;
  readonly nextGen: number;
}

type Commit =
  | { kind: 'skipped'; reason: string }
  | { kind: 'committed'; after: ReadinessSummary; clock: PendingClock | null };

type Loaded =
  | { kind: 'skipped'; reason: string }
  // The turn already committed; `rearm` is the trigger its phase should have armed.
  | { kind: 'taken'; phase: PhaseRow; rearm: ResolveTrigger }
  | { kind: 'loaded'; turn: Turn };

/**
 * One AI power's turn in one phase (DESIGN_DOC §11): asks the LLM for orders, checks them, and
 * commits them with the AI marked ready. The LLM call happens outside any transaction; the commit
 * re-checks everything under the phase lock, so a replayed job or a phase that resolved meanwhile
 * writes nothing.
 */
export function createAiTurnHandler(deps: AiTurnDeps) {
  return async (job: Job<AiTurnJobData>): Promise<void> => {
    const context = { jobId: job.id, ...job.data };
    const loaded = await loadTurn(deps.db, job.data);
    if (loaded.kind === 'skipped') {
      logger.info({ ...context, reason: loaded.reason }, 'ai turn skipped');
      return;
    }
    if (loaded.kind === 'taken') {
      // A replay after the commit: the first run may have died before swapping the clock job.
      await rearm(deps.clock, loaded.phase, loaded.rearm);
      logger.info({ ...context, reason: 'turn already taken' }, 'ai turn skipped');
      return;
    }

    const decision = await decide(deps.llm, loaded.turn, context);
    const commit = await deps.db.transaction((transaction) =>
      commitTurn(transaction, job.data, loaded.turn.seat, decision),
    );
    if (commit.kind === 'skipped') {
      logger.info({ ...context, reason: commit.reason }, 'ai turn skipped');
      return;
    }

    deps.emitter.to(gameRoom(job.data.gameId)).emit('ready:changed', readinessCounts(commit.after));
    logger.info(
      {
        ...context,
        source: decision.source,
        attempts: decision.attempts,
        orders: decision.orders.length,
      },
      'ai turn committed',
    );
    if (commit.clock) {
      await swapClock(deps.clock, commit.clock);
    }
  };
}

async function loadTurn(db: DbClient, { gameId, phaseId, power }: AiTurnJobData): Promise<Loaded> {
  const [phase] = await db.select().from(phases).where(eq(phases.id, phaseId));
  if (!phase || phase.resolvedAt) {
    return { kind: 'skipped', reason: 'phase already resolved' };
  }
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (game?.status !== 'active') {
    return { kind: 'skipped', reason: 'game is not active' };
  }
  const seats = await db.select().from(players).where(eq(players.gameId, gameId));
  const seat = seats.find((candidate) => candidate.isAi && candidate.power === power);
  if (!seat) {
    return { kind: 'skipped', reason: 'no AI seat for this power' };
  }
  const readiness = await db
    .select()
    .from(phaseReadiness)
    .where(eq(phaseReadiness.phaseId, phaseId));
  const summary = summarizeReadiness(phase, seats, readiness);
  if (!summary.affected.has(seat.id)) {
    return { kind: 'skipped', reason: 'nothing to do this phase' };
  }
  if (summary.ready.has(seat.id)) {
    return { kind: 'taken', phase, rearm: liveTrigger(summary) };
  }

  const [memoryRow] = await db
    .select()
    .from(aiMemory)
    .where(and(eq(aiMemory.gameId, gameId), eq(aiMemory.power, power)));
  const notes = memoryRow?.memory.notes;
  const board = phase.boardState;
  const options = optionsFor(board, power);
  return {
    kind: 'loaded',
    turn: {
      seat,
      power,
      board,
      legal: new Map(
        options.flatMap(({ orders: choices }) =>
          choices.map((order) => [describeOrder(order), order] as const),
        ),
      ),
      context: {
        power,
        year: board.year,
        season: board.season,
        phaseType: board.phaseType,
        units: board.units.map((unit) => ({
          power: unit.owner,
          type: unit.type,
          location: unit.location,
        })),
        supplyCenters: centersByPower(board),
        neutralCenters: neutralCenters(board),
        provinceNames: provinceNames(options, neutralCenters(board)),
        options,
        adjustment: board.phaseType === 'build' ? { delta: adjustmentDelta(board, power) } : null,
        lastPhase: await lastPhase(db, gameId, seats),
        memory: typeof notes === 'string' ? notes : '',
        chat: await visibleChat(db, gameId, seat.id, seats),
      },
    },
  };
}

async function decide(
  llm: LlmClient | null,
  turn: Turn,
  context: Record<string, unknown>,
): Promise<Decision> {
  const keep = { orders: [], memory: turn.context.memory };
  if (!llm) {
    return { ...keep, source: 'disabled', attempts: 0 };
  }
  if (turn.legal.size === 0) {
    return { ...keep, source: 'nothing to order', attempts: 0 };
  }
  let request: StructuredRequest = buildTurnRequest(turn.context);
  for (let attempt = 1; attempt <= AI_TURN_ATTEMPTS; attempt += 1) {
    let answer: unknown;
    try {
      ({ data: answer } = await llm.complete<unknown>(request));
    } catch (err) {
      if (err instanceof LlmRateLimitError) {
        throw err;
      }
      if (err instanceof TokenBudgetExceededError) {
        logger.warn({ ...context, err }, 'ai turn takes the phase defaults: token budget used up');
        return { ...keep, source: 'budget', attempts: attempt - 1 };
      }
      logger.warn({ ...context, err, attempt }, 'ai turn llm call failed');
      continue;
    }
    // A host that doesn't enforce strict mode can return any JSON.
    if (!isTurnAnswer(answer)) {
      logger.warn({ ...context, attempt }, 'ai turn answer is not an orders and memory object');
      continue;
    }
    const checked = checkAnswer(turn, answer);
    if (checked.problems.length === 0) {
      return {
        orders: checked.orders,
        memory: answer.memory.slice(0, AI_MEMORY_MAX_CHARS),
        source: 'llm',
        attempts: attempt,
      };
    }
    logger.warn({ ...context, attempt, problems: checked.problems }, 'ai turn orders rejected');
    request = retryTurnRequest(request, answer, checked.problems);
  }
  return { ...keep, source: 'fallback', attempts: AI_TURN_ATTEMPTS };
}

async function commitTurn(
  transaction: DbTransaction,
  { gameId, phaseId }: AiTurnJobData,
  seat: PlayerRow,
  decision: Decision,
): Promise<Commit> {
  const [phase] = await transaction
    .select()
    .from(phases)
    .where(and(eq(phases.id, phaseId), isNull(phases.resolvedAt)))
    .for('update');
  if (!phase) {
    return { kind: 'skipped', reason: 'phase resolved before the turn committed' };
  }
  const [game] = await transaction
    .select()
    .from(games)
    .where(eq(games.id, gameId))
    .for('no key update');
  if (game?.status !== 'active') {
    return { kind: 'skipped', reason: 'game is not active' };
  }
  const before = await summaryOf(transaction, phase);
  if (before.ready.has(seat.id)) {
    return { kind: 'skipped', reason: 'turn already taken' };
  }

  await transaction
    .delete(orders)
    .where(and(eq(orders.phaseId, phaseId), eq(orders.playerId, seat.id)));
  if (decision.orders.length > 0) {
    await transaction.insert(orders).values(
      decision.orders.map(({ unit, action, ...orderData }) => ({
        gameId,
        phaseId,
        playerId: seat.id,
        unit,
        action,
        orderData,
      })),
    );
  }
  await transaction
    .insert(aiMemory)
    .values({ gameId, power: seat.power as Power, memory: { notes: decision.memory } })
    .onConflictDoUpdate({
      target: [aiMemory.gameId, aiMemory.power],
      set: { memory: { notes: decision.memory }, updatedAt: sql`now()` },
    });
  // Ready on its own; summarizeReadiness counts a ready AI as voting to skip the grace window.
  await transaction
    .insert(phaseReadiness)
    .values({ gameId, phaseId, playerId: seat.id, isReady: true })
    .onConflictDoUpdate({
      target: [phaseReadiness.phaseId, phaseReadiness.playerId],
      set: { isReady: true, updatedAt: sql`now()` },
    });

  const after = await summaryOf(transaction, phase);
  const change = planClockChange(before, after);
  if (!change) {
    return { kind: 'committed', after, clock: null };
  }
  // Same rule as the routes: a trigger change moves the generation on in the same transaction.
  const [bumped] = await transaction
    .update(phases)
    .set({ schedulerGen: sql`${phases.schedulerGen} + 1` })
    .where(eq(phases.id, phaseId))
    .returning({ schedulerGen: phases.schedulerGen });
  if (!bumped) {
    throw new Error(`No phase ${phaseId} to reschedule`);
  }
  return {
    kind: 'committed',
    after,
    clock: { phase, change, previousGen: phase.schedulerGen, nextGen: bumped.schedulerGen },
  };
}

// The turn has committed, so a Redis failure is logged rather than retried; reconcile arms the
// phase once it is overdue.
// Unlike a resolution, a committed turn can repair its clock on retry: a failure here fails the job,
// and the retry finds the turn taken and re-arms the live trigger (rearm). Redis being down is
// transient, so the job retries until it is back.
async function swapClock(clock: PhaseClockQueue, pending: PendingClock): Promise<void> {
  const { phase, change, previousGen, nextGen } = pending;
  try {
    await swapResolution(clock, phase, change, previousGen, nextGen);
  } catch (err) {
    throw new Error(`swapping the phase clock job for phase ${phase.id} failed`, { cause: err });
  }
}

// Arms the live trigger unless its job is already pending; a no-op in the usual replay.
async function rearm(clock: PhaseClockQueue, phase: PhaseRow, trigger: ResolveTrigger) {
  const data = { gameId: phase.gameId, phaseId: phase.id, trigger, gen: phase.schedulerGen };
  if (await ensureResolution(clock, data, triggerDelayMs(trigger, phase.deadlineAt))) {
    logger.warn(data, 'replayed ai turn found its phase without a resolve job; armed it');
  }
}

/**
 * Maps the model's choices back to game orders and checks the set as a human's would be checked:
 * the schema keeps each choice legal, so what's left is one order per unit and builds owed. Each
 * problem names the choice, so a retry can fix exactly those.
 */
function checkAnswer(turn: Turn, answer: AiTurnAnswer): { orders: Order[]; problems: string[] } {
  const problems: string[] = [];
  const chosen: { order: Order; choice: string }[] = [];
  for (const choice of answer.orders) {
    const order = turn.legal.get(choice);
    if (order) {
      chosen.push({ order, choice });
    } else {
      problems.push(`"${choice}" is not one of your listed orders`);
    }
  }
  const gameOrders = chosen.map(({ order }) => order);
  for (const { index, reason } of validateOrders(turn.board, turn.power, gameOrders)) {
    problems.push(`${chosen[index]?.choice ?? 'an order'}: ${reason}`);
  }
  return { orders: gameOrders, problems };
}

async function summaryOf(transaction: DbTransaction, phase: PhaseRow): Promise<ReadinessSummary> {
  const seats = await transaction.select().from(players).where(eq(players.gameId, phase.gameId));
  const readiness = await transaction
    .select()
    .from(phaseReadiness)
    .where(eq(phaseReadiness.phaseId, phase.id));
  return summarizeReadiness(phase, seats, readiness);
}

// Every legal order the power has, grouped by unit, or by province for builds.
function optionsFor(board: BoardState, power: Power): { label: string; orders: Order[] }[] {
  const units = [...board.units, ...board.dislodged.map(({ unit }) => unit)];
  const groups = new Map<string, Order[]>();
  for (const order of legalOrders(board, power)) {
    const key = order.action === 'build' ? (order.unit.split('/')[0] ?? order.unit) : order.unit;
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }
  return [...groups].map(([key, choices]) => {
    const unit = units.find((candidate) => candidate.location === key && candidate.owner === power);
    return { label: unit ? `${unit.type} ${key}` : `build at ${key}`, orders: choices };
  });
}

function neutralCenters(board: BoardState): ProvinceCode[] {
  return PROVINCE_CODES.filter(
    (code) => CLASSIC_PROVINCES[code].supplyCenter && !board.supplyCenters[code],
  );
}

// Names for every province the power's orders mention, so the model knows tyr is Tyrolia.
function provinceNames(
  options: readonly { orders: readonly Order[] }[],
  extra: readonly ProvinceCode[],
): Record<string, string> {
  const codes = new Set<string>(extra);
  for (const order of options.flatMap((group) => group.orders)) {
    for (const value of Object.values(order)) {
      if (typeof value === 'string') {
        codes.add(value.split('/')[0] ?? value);
      }
    }
  }
  const names: Record<string, string> = {};
  for (const code of PROVINCE_CODES) {
    if (codes.has(code)) {
      names[code] = CLASSIC_PROVINCES[code].name;
    }
  }
  return names;
}

function centersByPower(board: BoardState): Record<string, string[]> {
  const centers: Record<string, string[]> = {};
  for (const [center, owner] of Object.entries(board.supplyCenters)) {
    if (owner) {
      centers[owner] = [...(centers[owner] ?? []), center];
    }
  }
  return centers;
}

async function lastPhase(
  db: DbClient,
  gameId: string,
  seats: readonly PlayerRow[],
): Promise<TurnContext['lastPhase']> {
  const [previous] = await db
    .select()
    .from(phases)
    .where(and(eq(phases.gameId, gameId), isNotNull(phases.resolvedAt)))
    .orderBy(desc(phases.resolvedAt))
    .limit(1);
  if (!previous) {
    return null;
  }
  const rows = await db.select().from(orders).where(eq(orders.phaseId, previous.id));
  const powerOf = new Map(seats.map((seat) => [seat.id, seat.power ?? 'unknown']));
  return {
    label: `${previous.season} ${previous.year} ${previous.phaseType}`,
    orders: rows.map((row) => ({
      power: powerOf.get(row.playerId) ?? 'unknown',
      order: toOrderLike(row),
      result: row.result,
    })),
  };
}

function toOrderLike(row: OrderRow): Order {
  return { ...row.orderData, unit: row.unit, action: row.action } as Order;
}

// Public chat plus the AI's own private conversations, oldest first.
async function visibleChat(
  db: DbClient,
  gameId: string,
  seatId: string,
  seats: readonly PlayerRow[],
): Promise<TurnContext['chat']> {
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.gameId, gameId),
        or(
          isNull(messages.toPlayerId),
          eq(messages.toPlayerId, seatId),
          eq(messages.fromPlayerId, seatId),
        ),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(CHAT_MESSAGES);
  const powerOf = new Map(seats.map((seat) => [seat.id, seat.power ?? 'unknown']));
  return rows.reverse().map((row) => ({
    from: powerOf.get(row.fromPlayerId) ?? 'unknown',
    to: row.toPlayerId === null ? null : (powerOf.get(row.toPlayerId) ?? 'unknown'),
    text: row.text.slice(0, CHAT_MESSAGE_CHARS),
  }));
}
