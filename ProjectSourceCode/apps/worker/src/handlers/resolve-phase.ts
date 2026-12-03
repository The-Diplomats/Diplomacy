import { defaultOrders, resolve } from '@diplomacy/adjudicator';
import {
  type CivilDisorderChanged,
  type GameEnded,
  gameRoom,
  type OrderResult,
  type PhaseResolved,
} from '@diplomacy/contracts';
import {
  type DbClient,
  type DbTransaction,
  games,
  type OrderRow,
  orders,
  phaseReadiness,
  type PhaseRow,
  phases,
  players,
} from '@diplomacy/db';
import { AFK_LOCK_THRESHOLD, type Order, type Power } from '@diplomacy/game-types';
import {
  aiPowersToAct,
  type AiTurnsQueue,
  ensureResolution,
  liveTrigger,
  type PhaseClockQueue,
  phaseDeadlineAt,
  queueAiTurns,
  type ResolvePhaseJobData,
  type ResolveTrigger,
  summarizeReadiness,
  triggerDelayMs,
} from '@diplomacy/queues';
import { DelayedError, type Job } from 'bullmq';
import { eq } from 'drizzle-orm';

import type { DiplomacyEmitter } from '../emitter.js';
import { logger } from '../log.js';

// Fewer unlocked humans than this, after a seat locks, abandons the game.
const MIN_ACTIVE_HUMANS = 2;

export interface ResolvePhaseDeps {
  db: DbClient;
  clock: PhaseClockQueue;
  aiTurns: AiTurnsQueue;
  emitter: DiplomacyEmitter;
  now?: () => Date;
}

interface NextPhase {
  readonly phase: PhaseRow;
  readonly trigger: ResolveTrigger;
}

interface OpenedPhase extends NextPhase {
  // AI powers with a decision in the new phase, each needing a turn.
  readonly aiPowers: readonly Power[];
}

type Outcome =
  | { kind: 'skipped'; reason: string }
  | { kind: 'early'; deadlineAt: Date }
  | { kind: 'rearm'; phase: PhaseRow; trigger: ResolveTrigger }
  | {
      kind: 'resolved';
      resolved: PhaseResolved;
      civilDisorder: CivilDisorderChanged[];
      ended: GameEnded | null;
      next: OpenedPhase | null;
    };

/**
 * Resolves the phase a resolve-phase job names, once: the phase row lock serializes it against
 * readiness changes and other workers, and the generation and trigger checks drop jobs a later
 * schedule replaced (DESIGN_DOC §10).
 */
export function createResolvePhaseHandler(deps: ResolvePhaseDeps) {
  const now = deps.now ?? (() => new Date());

  return async (job: Job<ResolvePhaseJobData>, token?: string): Promise<void> => {
    const { gameId, phaseId, trigger, gen } = job.data;
    const context = { jobId: job.id, gameId, phaseId, trigger, gen };
    const outcome = await deps.db.transaction((transaction) =>
      resolveLocked(transaction, job.data, now()),
    );

    switch (outcome.kind) {
      case 'skipped':
        logger.info({ ...context, reason: outcome.reason }, 'resolve-phase skipped');
        return;
      case 'early':
        // The backend's clock set the delay and this worker's clock fired it; wait out the gap
        // under the same job id instead of resolving before the deadline.
        logger.info({ ...context, deadlineAt: outcome.deadlineAt }, 'deadline job fired early');
        await job.moveToDelayed(outcome.deadlineAt.getTime(), token);
        throw new DelayedError();
      case 'rearm':
        logger.warn(
          { ...context, liveTrigger: outcome.trigger },
          'readiness changed without the phase clock; re-arming',
        );
        await arm(deps.clock, { phase: outcome.phase, trigger: outcome.trigger });
        return;
      case 'resolved': {
        if (outcome.next) {
          await arm(deps.clock, outcome.next);
        }
        const room = deps.emitter.to(gameRoom(gameId));
        room.emit('phase:resolved', outcome.resolved);
        for (const change of outcome.civilDisorder) {
          room.emit('cd:changed', change);
        }
        if (outcome.ended) {
          room.emit('game:ended', outcome.ended);
        }
        // After the events: AI turns start minutes later anyway, and a stalled Redis call here
        // shouldn't hold back the players' notifications.
        if (outcome.next) {
          await queueTurns(deps.aiTurns, outcome.next);
        }
        logger.info(
          {
            ...context,
            nextPhaseId: outcome.next?.phase.id ?? null,
            ended: outcome.ended?.status ?? null,
          },
          'phase resolved',
        );
      }
    }
  };
}

async function resolveLocked(
  transaction: DbTransaction,
  data: ResolvePhaseJobData,
  now: Date,
): Promise<Outcome> {
  const [phase] = await transaction
    .select()
    .from(phases)
    .where(eq(phases.id, data.phaseId))
    .for('update');
  if (!phase || phase.resolvedAt) {
    return { kind: 'skipped', reason: 'phase already resolved' };
  }
  if (phase.schedulerGen !== data.gen) {
    return { kind: 'skipped', reason: 'replaced by a newer schedule' };
  }
  // Not a full update lock: that would also hold up every insert referencing the game (chat,
  // readiness) for the length of the resolution.
  const [game] = await transaction
    .select()
    .from(games)
    .where(eq(games.id, phase.gameId))
    .for('no key update');
  if (game?.status !== 'active') {
    return { kind: 'skipped', reason: 'game is not active' };
  }

  const seats = await transaction.select().from(players).where(eq(players.gameId, game.id));
  const readiness = await transaction
    .select()
    .from(phaseReadiness)
    .where(eq(phaseReadiness.phaseId, phase.id));
  const summary = summarizeReadiness(phase, seats, readiness);
  if (data.trigger === 'deadline') {
    if (phase.deadlineAt.getTime() > now.getTime()) {
      return { kind: 'early', deadlineAt: phase.deadlineAt };
    }
  } else if (data.trigger !== liveTrigger(summary)) {
    return { kind: 'rearm', phase, trigger: liveTrigger(summary) };
  }

  // Defaults stand in for every unit nobody ordered, so the adjudicator sees a complete set.
  const board = phase.boardState;
  const stored = await transaction.select().from(orders).where(eq(orders.phaseId, phase.id));
  const powerOf = new Map(seats.map((seat) => [seat.id, seat.power]));
  const submittedBy = new Map<Power, Order[]>();
  for (const row of stored) {
    const power = powerOf.get(row.playerId);
    if (power) {
      submittedBy.set(power, [...(submittedBy.get(power) ?? []), toOrder(row)]);
    }
  }
  const defaults = seats.flatMap((seat) =>
    seat.power
      ? defaultOrders(board, seat.power, submittedBy.get(seat.power) ?? []).map((order) => ({
          playerId: seat.id,
          order,
        }))
      : [],
  );
  const resolution = resolve(board, [
    ...stored.map(toOrder),
    ...defaults.map(({ order }) => order),
  ]);
  const results: Partial<Record<string, OrderResult>> = { ...resolution.results };

  for (const row of stored) {
    await transaction
      .update(orders)
      .set({ result: results[row.unit] ?? null })
      .where(eq(orders.id, row.id));
  }
  if (defaults.length > 0) {
    await transaction.insert(orders).values(
      defaults.map(({ playerId, order: { unit, action, ...orderData } }) => ({
        gameId: game.id,
        phaseId: phase.id,
        playerId,
        unit,
        action,
        orderData,
        result: results[unit] ?? null,
      })),
    );
  }

  // A human who had a decision missed the phase by sending no orders and not being ready; taking
  // part either way ends the run of misses, so only consecutive misses lock the seat.
  const submitted = new Set(stored.map((row) => row.playerId));
  const civilDisorder: CivilDisorderChanged[] = [];
  for (const seat of seats) {
    if (seat.isAi || !summary.affected.has(seat.id)) {
      continue;
    }
    const tookPart = submitted.has(seat.id) || summary.ready.has(seat.id);
    if (tookPart && seat.afkCounter === 0) {
      continue;
    }
    const afkCounter = tookPart ? 0 : seat.afkCounter + 1;
    const locked = afkCounter >= AFK_LOCK_THRESHOLD;
    await transaction.update(players).set({ afkCounter, locked }).where(eq(players.id, seat.id));
    civilDisorder.push({ gameId: game.id, playerId: seat.id, afkCounter, locked });
  }

  await transaction.update(phases).set({ resolvedAt: now }).where(eq(phases.id, phase.id));

  const newlyLocked = new Set(
    civilDisorder.filter((change) => change.locked).map((change) => change.playerId),
  );
  const seatsAfter = seats.map((seat) =>
    newlyLocked.has(seat.id) ? { ...seat, locked: true } : seat,
  );
  const ended = endOf(resolution.winner, newlyLocked.size > 0, seatsAfter, game.id);
  if (ended) {
    // Ending the game leaves it with no open phase, so nothing can be ordered or scheduled.
    await transaction
      .update(games)
      .set({
        status: ended.status,
        winnerPower: ended.winnerPower,
        finishedAt: now,
        finalBoardState: resolution.nextBoard,
      })
      .where(eq(games.id, game.id));
    return {
      kind: 'resolved',
      resolved: { gameId: game.id, resolvedPhaseId: phase.id, results, nextPhase: null },
      civilDisorder,
      ended,
      next: null,
    };
  }

  const nextBoard = resolution.nextBoard;
  const [next] = await transaction
    .insert(phases)
    .values({
      gameId: game.id,
      year: nextBoard.year,
      season: nextBoard.season,
      phaseType: nextBoard.phaseType,
      boardState: nextBoard,
      deadlineAt: phaseDeadlineAt(nextBoard.phaseType, game.movementDeadlineSeconds, now),
    })
    .returning();
  if (!next) {
    throw new Error(`Phase ${phase.id} resolved but its successor wasn't created`);
  }
  const nextSummary = summarizeReadiness(next, seatsAfter, []);
  return {
    kind: 'resolved',
    resolved: {
      gameId: game.id,
      resolvedPhaseId: phase.id,
      results,
      nextPhase: toPhaseBody(next),
    },
    civilDisorder,
    ended: null,
    next: {
      phase: next,
      trigger: liveTrigger(nextSummary),
      aiPowers: aiPowersToAct(nextSummary, seatsAfter),
    },
  };
}

// The database work has committed, so a Redis failure is logged rather than retried: retrying
// would find the phase resolved and do nothing. Reconcile arms the phase once it is overdue. A
// re-arm reuses its generation, so a failed job may still hold the id; ensureResolution replaces
// it.
async function arm(clock: PhaseClockQueue, { phase, trigger }: NextPhase): Promise<void> {
  const data = { gameId: phase.gameId, phaseId: phase.id, trigger, gen: phase.schedulerGen };
  try {
    await ensureResolution(clock, data, triggerDelayMs(trigger, phase));
  } catch (err) {
    logger.error({ err, ...data }, 'arming the phase clock failed; reconcile arms it once overdue');
  }
}

// Also after commit: a turn that can't be queued leaves that AI to the phase defaults at the
// deadline.
async function queueTurns(aiTurns: AiTurnsQueue, next: OpenedPhase): Promise<void> {
  if (next.aiPowers.length === 0) {
    return;
  }
  try {
    await queueAiTurns(aiTurns, next.phase, next.aiPowers);
  } catch (err) {
    logger.error(
      { err, gameId: next.phase.gameId, phaseId: next.phase.id, powers: next.aiPowers },
      'queueing ai turns failed; those powers take the phase defaults',
    );
  }
}

function endOf(
  winner: Power | null,
  seatLocked: boolean,
  seats: readonly { isAi: boolean; locked: boolean }[],
  gameId: string,
): GameEnded | null {
  if (winner) {
    return { gameId, status: 'finished', winnerPower: winner };
  }
  const activeHumans = seats.filter((seat) => !seat.isAi && !seat.locked).length;
  // Only a lock in this phase can abandon the game, so a game that started with few humans isn't
  // ended by its first resolution.
  if (seatLocked && activeHumans < MIN_ACTIVE_HUMANS) {
    return { gameId, status: 'abandoned', winnerPower: null };
  }
  return null;
}

function toOrder(row: OrderRow): Order {
  // Rows are written only from orders that passed validation or from defaults, so the stored
  // action and details always form a valid Order.
  return { ...row.orderData, unit: row.unit, action: row.action } as Order;
}

function toPhaseBody(phase: PhaseRow): NonNullable<PhaseResolved['nextPhase']> {
  const board = phase.boardState;
  return {
    id: phase.id,
    gameId: phase.gameId,
    phaseType: phase.phaseType,
    deadlineAt: phase.deadlineAt.toISOString(),
    resolvedAt: null,
    // The response type wants its own arrays rather than the board's read-only ones.
    boardState: {
      ...board,
      units: [...board.units],
      dislodged: [...board.dislodged],
      standoffs: [...board.standoffs],
    },
  };
}
