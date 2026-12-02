import { randomUUID } from 'node:crypto';

import {
  type AiTurnAnswer,
  type LlmClient,
  LlmRateLimitError,
  type StructuredRequest,
} from '@diplomacy/ai';
import { maskProfanity } from '@diplomacy/contracts/chat-filter';
import { aiMemory, type DbClient, messages, orders, phaseReadiness, phases } from '@diplomacy/db';
import { CLASSIC_PROVINCES, type Power, PROVINCE_CODES } from '@diplomacy/game-types';
import {
  type AiTurnJobData,
  createPhaseClockQueue,
  GRACE_PERIOD_MS,
  type PhaseClockQueue,
  scheduleResolution,
} from '@diplomacy/queues';
import type { Job } from 'bullmq';
import { and, eq, sql } from 'drizzle-orm';
import Redis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { TokenBudgetExceededError } from '../ai/budget.js';
import { createMockLlm } from '../ai/setup.js';
import type { DiplomacyEmitter } from '../emitter.js';
import { createTestDb, deleteSeeded, type SeededGame, seedGame } from '../test/games.js';
import { AI_TURN_ATTEMPTS, createAiTurnHandler } from './ai-take-turn.js';

const HUMANS: Power[] = ['france', 'england', 'germany'];

let db: DbClient;
let connection: Redis;
let clock: PhaseClockQueue;
const seeded: SeededGame[] = [];
const emitted: { room: string; event: string; payload: unknown }[] = [];

// Records each emit with its rooms, joined by a space when it goes to several.
function roomsOperator(rooms: string[]) {
  return {
    to: (room: string) => roomsOperator([...rooms, room]),
    emit: (event: string, payload: unknown) => {
      emitted.push({ room: rooms.join(' '), event, payload });
    },
  };
}

const emitter = { to: (room: string) => roomsOperator([room]) } as unknown as DiplomacyEmitter;

beforeAll(() => {
  db = createTestDb();
  connection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
  });
  clock = createPhaseClockQueue(connection, { prefix: `test-${randomUUID()}` });
});

beforeEach(() => {
  emitted.length = 0;
});

// Redis and Postgres are cleaned up independently, so one failing still closes the other; the first
// error is rethrown for Vitest to report.
afterAll(async () => {
  const results = await Promise.allSettled([
    clock.obliterate({ force: true }).finally(async () => {
      await clock.close();
      connection.disconnect();
    }),
    deleteSeeded(db, seeded).finally(() => db.$client.end()),
  ]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) {
    throw failed.reason;
  }
});

describe('ai-take-turn', () => {
  test('legal orders from the model are saved with its notes, and the AI is ready', async () => {
    const game = await seed();
    const llm = scripted([answer([move('ven', 'tyr')], 'Watch Austria.')]);

    await handler(llm)(job(game, 'italy'));

    expect(await ordersOf(game, 'italy')).toEqual([
      { unit: 'ven', action: 'move', orderData: { to: 'tyr' } },
    ]);
    expect(await notesOf(game, 'italy')).toBe('Watch Austria.');
    expect(await isReady(game, 'italy')).toBe(true);
    expect(emitted).toEqual([
      {
        room: `game:${game.gameId}`,
        event: 'ready:changed',
        payload: expect.objectContaining({ readyCount: 1, affectedCount: 7 }),
      },
    ]);
  });

  test('rejected orders go back to the model with the reasons, once per attempt', async () => {
    // Strict mode keeps a real model to the listed orders; a scripted one can still stray.
    const game = await seed();
    const llm = scripted([
      answer([move('ven', 'par')], 'first'),
      answer([move('ven', 'tyr')], 'second'),
    ]);

    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(2);
    const feedback = String(llm.requests[1]?.messages.at(-1)?.content);
    expect(feedback).toContain('"ven -> par" is not one of your listed orders');
    expect(await ordersOf(game, 'italy')).toHaveLength(1);
    expect(await notesOf(game, 'italy')).toBe('second');
  });

  test('after three bad answers the AI takes the phase defaults and keeps its notes', async () => {
    const game = await seed();
    await db
      .insert(aiMemory)
      .values({ gameId: game.gameId, power: 'italy', memory: { notes: 'old plan' } });
    const nonsense = answer([move('atlantis', 'tyr')], 'new plan');
    const llm = scripted([nonsense, new Error('socket hang up'), nonsense]);

    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(AI_TURN_ATTEMPTS);
    expect(await ordersOf(game, 'italy')).toEqual([]);
    expect(await notesOf(game, 'italy')).toBe('old plan');
    expect(await isReady(game, 'italy')).toBe(true);
  });

  test('without a model, or with the token budget used up, the defaults stand in at once', async () => {
    const game = await seed();
    const exhausted = scripted([new TokenBudgetExceededError(150_000, 150_000)]);

    await handler(null)(job(game, 'italy'));
    await handler(exhausted)(job(game, 'austria'));

    expect(exhausted.requests).toHaveLength(1);
    expect(await isReady(game, 'italy')).toBe(true);
    expect(await isReady(game, 'austria')).toBe(true);
  });

  test('a rate limit is left to the queue and writes nothing', async () => {
    const game = await seed();

    await expect(
      handler(scripted([new LlmRateLimitError(60_000)]))(job(game, 'italy')),
    ).rejects.toBeInstanceOf(LlmRateLimitError);

    expect(await isReady(game, 'italy')).toBe(false);
    expect(emitted).toEqual([]);
  });

  test('running the same turn twice asks the model and writes once', async () => {
    const game = await seed();
    const llm = scripted([
      answer([move('ven', 'tyr')], 'once', [{ to: 'public', text: 'Italy is at peace.' }]),
    ]);

    await handler(llm)(job(game, 'italy'));
    const written = await turnRows(game, 'italy');
    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(1);
    expect(emitted).toHaveLength(2);
    expect(written.messages).toHaveLength(1);
    expect(await turnRows(game, 'italy')).toEqual(written);
  });

  test('an answer without the turn’s shape counts as a failed attempt', async () => {
    const game = await seed();
    const llm = scripted([
      { orders: [] } as unknown as AiTurnAnswer,
      answer([move('ven', 'tyr')], 'shaped'),
    ]);

    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(2);
    expect(await notesOf(game, 'italy')).toBe('shaped');
  });

  test('a clock swap that fails after the commit fails the job, and the retry arms grace', async () => {
    const game = await seed();
    for (const power of [...HUMANS, 'austria', 'russia', 'turkey'] as const) {
      await setReady(game, power);
    }
    const unreachable = {
      remove: () => Promise.reject(new Error('redis unreachable')),
      add: () => Promise.reject(new Error('redis unreachable')),
    } as unknown as PhaseClockQueue;

    await expect(
      createAiTurnHandler({ db, llm: null, clock: unreachable, emitter })(job(game, 'italy')),
    ).rejects.toThrow('swapping the phase clock job');
    expect(await isReady(game, 'italy')).toBe(true);
    expect(emitted).toHaveLength(1);

    await handler(null)(job(game, 'italy'));

    expect(await armedFor(game)).toEqual([`grace-${game.phaseId}-1`]);
  });

  test('a turn for a phase that already resolved does nothing', async () => {
    const game = await seed();
    await db.update(phases).set({ resolvedAt: new Date() }).where(eq(phases.id, game.phaseId));
    const llm = scripted([]);

    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(0);
    expect(await isReady(game, 'italy')).toBe(false);
  });

  test('a phase that resolves while the model is thinking gets nothing written', async () => {
    const game = await seed();
    const resolvesMidTurn: LlmClient = {
      model: 'slow',
      async complete<T>() {
        await db.update(phases).set({ resolvedAt: new Date() }).where(eq(phases.id, game.phaseId));
        return { data: answer([move('ven', 'tyr')], 'too late') as T, usage: NO_USAGE };
      },
    };

    await handler(resolvesMidTurn)(job(game, 'italy'));

    expect(await ordersOf(game, 'italy')).toEqual([]);
    expect(await isReady(game, 'italy')).toBe(false);
    expect(emitted).toEqual([]);
  });

  test('the last AI to be ready swaps the deadline for the grace window, and says when it ends', async () => {
    const game = await seed();
    for (const power of [...HUMANS, 'austria', 'russia', 'turkey'] as const) {
      await setReady(game, power);
    }
    await scheduleResolution(
      clock,
      { gameId: game.gameId, phaseId: game.phaseId, trigger: 'deadline', gen: 0 },
      3_600_000,
    );

    const readiedAt = Date.now();
    await handler(null)(job(game, 'italy'));

    const phase = await phaseOf(game);
    expect(phase?.schedulerGen).toBe(1);
    expect(await armedFor(game)).toEqual([`grace-${game.phaseId}-1`]);
    const graceEndsAt = phase?.graceEndsAt?.getTime() ?? 0;
    expect(Math.abs(graceEndsAt - (readiedAt + GRACE_PERIOD_MS))).toBeLessThan(5_000);
    const announced = emitted.find((sent) => sent.event === 'ready:changed');
    expect(announced?.payload).toMatchObject({
      graceActive: true,
      graceEndsAt: new Date(graceEndsAt).toISOString(),
    });
  });

  test('a replay after the turn committed re-arms a phase left without its resolve job', async () => {
    const game = await seed();
    await setReady(game, 'italy');
    // As if the first run bumped the generation and died before queueing the new job.
    await db.update(phases).set({ schedulerGen: 1 }).where(eq(phases.id, game.phaseId));
    const llm = scripted([]);

    await handler(llm)(job(game, 'italy'));

    expect(llm.requests).toHaveLength(0);
    expect(await armedFor(game)).toEqual([`deadline-${game.phaseId}-1`]);
  });

  test('the model sees public chat and its own conversations, not other players’ private ones', async () => {
    const game = await seed();
    const say = (from: Power, to: Power | null, text: string) => ({
      gameId: game.gameId,
      fromPlayerId: seatOf(game, from),
      toPlayerId: to ? seatOf(game, to) : null,
      text,
    });
    await db
      .insert(messages)
      .values([
        say('france', null, 'Hello all.'),
        say('germany', 'italy', 'Ally with me?'),
        say('france', 'england', 'Secret plan.'),
      ]);
    const llm = scripted([answer([], '')]);

    await handler(llm)(job(game, 'italy'));

    const prompt = String(llm.requests[0]?.messages[1]?.content);
    expect(prompt).toContain('[public] france: "Hello all."');
    expect(prompt).toContain('[germany to italy] germany: "Ally with me?"');
    expect(prompt).not.toContain('Secret plan.');
  });

  test('the mock model answers from its fixture, and the AI is ready on the defaults', async () => {
    const game = await seed();
    const mock = await createMockLlm(process.env);
    try {
      await handler(mock.llm)(job(game, 'italy'));
    } finally {
      mock.close();
    }

    expect(await notesOf(game, 'italy')).toBe('Mock turn: every unit holds.');
    expect(await isReady(game, 'italy')).toBe(true);
  });
});

const NO_USAGE = { promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0 };

function handler(llm: LlmClient | null) {
  return createAiTurnHandler({ db, llm, clock, emitter });
}

async function seed(): Promise<SeededGame> {
  const game = await seedGame(db, {
    humans: HUMANS,
    deadlineAt: new Date(Date.now() + 3_600_000),
  });
  seeded.push(game);
  return game;
}

function job(game: SeededGame, power: Power): Job<AiTurnJobData> {
  return {
    id: `test-${power}`,
    data: { gameId: game.gameId, phaseId: game.phaseId, power },
  } as Job<AiTurnJobData>;
}

/** An LLM that gives the scripted answers in order, throwing the errors, and keeps every request. */
function scripted(script: (AiTurnAnswer | Error)[]): LlmClient & { requests: StructuredRequest[] } {
  const requests: StructuredRequest[] = [];
  return {
    model: 'scripted',
    requests,
    async complete<T>(request: StructuredRequest) {
      requests.push(request);
      const next = script[requests.length - 1];
      if (!next) {
        throw new Error('the script ran out');
      }
      if (next instanceof Error) {
        throw next;
      }
      return { data: next as T, usage: NO_USAGE };
    },
  };
}

function answer(
  orderList: string[],
  memory: string,
  chat: AiTurnAnswer['messages'] = [],
): AiTurnAnswer {
  return { orders: orderList, messages: chat, memory };
}

function move(unit: string, to: string): string {
  return `${unit} -> ${to}`;
}

function seatOf(game: SeededGame, power: Power): string {
  const seat = game.seats.get(power);
  if (!seat) {
    throw new Error(`no seat for ${power}`);
  }
  return seat;
}

async function setReady(game: SeededGame, power: Power) {
  await db.insert(phaseReadiness).values({
    gameId: game.gameId,
    phaseId: game.phaseId,
    playerId: seatOf(game, power),
    isReady: true,
  });
}

async function phaseOf(game: SeededGame) {
  const [phase] = await db.select().from(phases).where(eq(phases.id, game.phaseId));
  return phase;
}

async function armedFor(game: SeededGame): Promise<(string | undefined)[]> {
  const jobs = await clock.getJobs(['delayed', 'waiting', 'prioritized']);
  return jobs.filter((entry) => entry.data.phaseId === game.phaseId).map((entry) => entry.id);
}

async function ordersOf(game: SeededGame, power: Power) {
  return db
    .select({ unit: orders.unit, action: orders.action, orderData: orders.orderData })
    .from(orders)
    .where(and(eq(orders.phaseId, game.phaseId), eq(orders.playerId, seatOf(game, power))));
}

async function notesOf(game: SeededGame, power: Power) {
  const [row] = await db
    .select()
    .from(aiMemory)
    .where(and(eq(aiMemory.gameId, game.gameId), eq(aiMemory.power, power)));
  return row?.memory.notes;
}

async function isReady(game: SeededGame, power: Power): Promise<boolean> {
  const [row] = await db
    .select()
    .from(phaseReadiness)
    .where(
      and(
        eq(phaseReadiness.phaseId, game.phaseId),
        eq(phaseReadiness.playerId, seatOf(game, power)),
      ),
    );
  return row?.isReady ?? false;
}

describe('ai chat', () => {
  test('public messages reach the game and DMs reach both sides, as from a player', async () => {
    const game = await seed();
    const llm = scripted([
      answer([move('ven', 'tyr')], 'talked', [
        { to: 'public', text: 'Italy wants peace in the Mediterranean.' },
        { to: 'germany', text: 'Take Bohemia, I take Trieste. Deal?' },
      ]),
    ]);

    await handler(llm)(job(game, 'italy'));

    const italy = seatOf(game, 'italy');
    const germany = seatOf(game, 'germany');
    const sent = await db.select().from(messages).where(eq(messages.fromPlayerId, italy));
    // Rows from one insert share a timestamp, so they're compared without relying on read order.
    expect(sent.map(({ toPlayerId, text }) => ({ toPlayerId, text }))).toEqual(
      expect.arrayContaining([
        { toPlayerId: null, text: 'Italy wants peace in the Mediterranean.' },
        { toPlayerId: germany, text: 'Take Bohemia, I take Trieste. Deal?' },
      ]),
    );
    expect(sent).toHaveLength(2);
    const chat = emitted.filter(({ event }) => event.startsWith('message:'));
    expect(chat).toEqual([
      {
        room: `game:${game.gameId}`,
        event: 'message:new',
        payload: expect.objectContaining({
          fromPower: 'italy',
          fromUsername: null,
          toPlayerId: null,
        }),
      },
      {
        room: `game:${game.gameId}:player:${italy} game:${game.gameId}:player:${germany}`,
        event: 'message:dm',
        payload: expect.objectContaining({ fromPlayerId: italy, toPlayerId: germany }),
      },
    ]);
  });

  test('the model sees its DMs past a busy public chat, and cut messages are marked', async () => {
    const game = await seed();
    const say = (from: Power, to: Power | null, words: string, at: number) => ({
      gameId: game.gameId,
      fromPlayerId: seatOf(game, from),
      toPlayerId: to ? seatOf(game, to) : null,
      text: words,
      createdAt: new Date(Date.UTC(2026, 10, 30, 12, 0, at)),
    });
    await db
      .insert(messages)
      .values([
        say('germany', 'italy', 'An old deal: Tyrolia stays empty.', 0),
        ...Array.from({ length: 25 }, (_, index) =>
          say('england', null, `Public ${index}.`, 2 + index),
        ),
        say('germany', 'italy', 'y'.repeat(600), 40),
      ]);
    const llm = scripted([answer([], '')]);

    await handler(llm)(job(game, 'italy'));

    const prompt = String(llm.requests[0]?.messages[1]?.content);
    expect(prompt).toContain('An old deal: Tyrolia stays empty.');
    expect(prompt).not.toContain('Public 4.');
    expect(prompt).toContain('Public 5.');
    expect(prompt).toContain(`"${'y'.repeat(500)}…"`);
    expect(prompt.indexOf('An old deal')).toBeLessThan(prompt.indexOf('Public 5.'));
  });

  test('its own public messages don’t use up the DM slots, and same-millisecond replies keep order', async () => {
    const game = await seed();
    const italy = seatOf(game, 'italy');
    const germany = seatOf(game, 'germany');
    // Microseconds apart inside one millisecond, which a JavaScript Date can't hold.
    const at = (micros: number) =>
      sql`${'2026-11-30T12:00:00.000000Z'}::timestamptz + ${micros} * interval '1 microsecond'`;
    await db.insert(messages).values([
      {
        gameId: game.gameId,
        fromPlayerId: germany,
        toPlayerId: italy,
        text: 'Deal?',
        createdAt: at(100),
      },
      {
        gameId: game.gameId,
        fromPlayerId: italy,
        toPlayerId: germany,
        text: 'Deal.',
        createdAt: at(200),
      },
      ...Array.from({ length: 21 }, (_, index) => ({
        gameId: game.gameId,
        fromPlayerId: italy,
        toPlayerId: null,
        text: `Italy says ${index}.`,
        createdAt: at(1_000_000 + index),
      })),
    ]);
    const llm = scripted([answer([], '')]);

    await handler(llm)(job(game, 'italy'));

    const lines = String(llm.requests[0]?.messages[1]?.content)
      .split('\n')
      .filter((line) => line.startsWith('['));
    expect(lines.slice(0, 3)).toEqual([
      '[germany to italy] germany: "Deal?"',
      '[italy to germany] italy: "Deal."',
      '[public] italy: "Italy says 1."',
    ]);
    expect(lines).toHaveLength(22);
  });

  test('a public message naming a real target is dropped; bluffs and DMs go through', async () => {
    const game = await seed();
    const llm = scripted([
      answer([move('ven', 'tyr')], 'secret', [
        { to: 'public', text: 'Tyrolia looks lonely, just saying.' },
        { to: 'public', text: 'anyone else think TYR is overrated' },
        { to: 'public', text: 'feeling very Tyrolian today' },
        { to: 'public', text: 'Tyro\u200blia is mine' },
        { to: 'public', text: 'heading into _Tyrolia_' },
        { to: 'public', text: '\uff34\uff59\uff52\uff4f\uff4c\uff49\uff41 is mine' },
        { to: 'public', text: 'that was a neat trick' },
        { to: 'public', text: 'Piedmont is looking mighty fine this fall.' },
        { to: 'germany', text: 'I am taking Tyrolia, stay out.' },
      ]),
    ]);

    await handler(llm)(job(game, 'italy'));

    const sent = await db
      .select()
      .from(messages)
      .where(eq(messages.fromPlayerId, seatOf(game, 'italy')));
    expect(sent.map(({ text }) => text).sort()).toEqual([
      'I am taking Tyrolia, stay out.',
      'Piedmont is looking mighty fine this fall.',
      'that was a neat trick',
    ]);
  });

  test('an AI’s chat gets the same profanity mask as a player’s, and province names pass', async () => {
    const game = await seed();
    const llm = scripted([
      answer([], 'clean', [
        { to: 'public', text: 'what a shit week for Austria' },
        { to: 'germany', text: 'shit, fine, deal' },
      ]),
    ]);

    await handler(llm)(job(game, 'italy'));

    const sent = await db
      .select()
      .from(messages)
      .where(eq(messages.fromPlayerId, seatOf(game, 'italy')));
    expect(sent.map(({ text }) => text).sort()).toEqual([
      '****, fine, deal',
      'what a **** week for Austria',
    ]);
    const words = [
      ...PROVINCE_CODES,
      ...PROVINCE_CODES.map((code) => CLASSIC_PROVINCES[code].name),
    ];
    expect(words.filter((word) => maskProfanity(word) !== word)).toEqual([]);
  });

  test('messages go through the chat rules: real recipients, not empty, cut and capped', async () => {
    const game = await seed();
    const llm = scripted([
      answer([], 'checked', [
        { to: 'italy', text: 'To myself.' },
        { to: 'atlantis', text: 'Nobody there.' },
        { to: 'public', text: '   ' },
        { to: 'public', text: 'bad\u0000byte' },
        { to: 'public', text: `${'x'.repeat(498)}\ufb03` },
        { to: 'england', text: 'One \u2014 truly.' },
        { to: 'france', text: 'Two.' },
        { to: 'turkey', text: 'Three, over the cap.' },
      ]),
    ]);

    await handler(llm)(job(game, 'italy'));

    const sent = await db
      .select()
      .from(messages)
      .where(eq(messages.fromPlayerId, seatOf(game, 'italy')));
    // NFKC turns the ligature into three letters; the cut applies after, to what is stored.
    expect(sent.map(({ text }) => text).sort()).toEqual([
      'One, truly.',
      'Two.',
      `${'x'.repeat(498)}ff`,
    ]);
  });

  test('a turn that ends on the defaults sends none of its rejected answers’ messages', async () => {
    const game = await seed();
    const rejected = answer([move('ven', 'par')], 'notes', [{ to: 'public', text: 'Hello.' }]);
    const llm = scripted([rejected, rejected, rejected]);

    await handler(llm)(job(game, 'italy'));
    await handler(null)(job(game, 'austria'));

    const sent = await db.select().from(messages).where(eq(messages.gameId, game.gameId));
    expect(llm.requests).toHaveLength(AI_TURN_ATTEMPTS);
    expect(sent).toEqual([]);
  });

  test('a turn’s messages keep their order and notes lose any NUL', async () => {
    const game = await seed();
    const llm = scripted([
      answer([], 'plan\u0000b', [
        { to: 'public', text: 'First.' },
        { to: 'public', text: 'Second.' },
        { to: 'public', text: 'Third.' },
      ]),
    ]);

    await handler(llm)(job(game, 'italy'));

    const sent = await db
      .select()
      .from(messages)
      .where(eq(messages.fromPlayerId, seatOf(game, 'italy')))
      .orderBy(messages.createdAt);
    expect(sent.map(({ text }) => text)).toEqual(['First.', 'Second.', 'Third.']);
    // Microseconds apart, which a JavaScript Date can't show, so counted in the database.
    const { rows } = await db.execute<{ distinct: number }>(
      sql`SELECT count(DISTINCT created_at)::int AS distinct FROM messages WHERE game_id = ${game.gameId}`,
    );
    expect(rows[0]?.distinct).toBe(3);
    expect(await notesOf(game, 'italy')).toBe('planb');
  });
});

describe('the legal order list', () => {
  test('matches what a human can pick, and two orders for one unit are sent back', async () => {
    const game = await seed();
    const llm = scripted([
      answer([move('ven', 'tyr'), 'ven hold'], 'first'),
      answer([move('ven', 'tyr'), move('rom', 'ven')], 'second'),
    ]);

    await handler(llm)(job(game, 'italy'));

    const prompt = String(llm.requests[0]?.messages[1]?.content);
    expect(prompt).toContain('army ven: ven hold | ven -> apu');
    const schema = llm.requests[0]?.schema as {
      properties: { orders: { items: { enum: string[] } } };
    };
    expect(schema.properties.orders.items.enum).toContain('rom supports ven -> tus');
    expect(String(llm.requests[1]?.messages.at(-1)?.content)).toContain(
      'ven hold: Another order already covers ven',
    );
    expect(await ordersOf(game, 'italy')).toHaveLength(2);
  });
});

// Everything a turn writes, to compare before and after a replay.
async function turnRows(game: SeededGame, power: Power) {
  const seat = seatOf(game, power);
  return {
    orders: await db.select().from(orders).where(eq(orders.playerId, seat)),
    memory: await db
      .select()
      .from(aiMemory)
      .where(and(eq(aiMemory.gameId, game.gameId), eq(aiMemory.power, power))),
    readiness: await db.select().from(phaseReadiness).where(eq(phaseReadiness.playerId, seat)),
    messages: await db.select().from(messages).where(eq(messages.fromPlayerId, seat)),
  };
}
