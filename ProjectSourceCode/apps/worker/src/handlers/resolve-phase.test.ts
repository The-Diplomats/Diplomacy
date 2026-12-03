import { randomUUID } from 'node:crypto';

import { type DbClient, games, orders, phaseReadiness, phases, players } from '@diplomacy/db';
import {
  type BoardState,
  CLASSIC_PROVINCES,
  type Power,
  PROVINCE_CODES,
} from '@diplomacy/game-types';
import {
  type AiTurnsQueue,
  createAiTurnsQueue,
  createPhaseClockQueue,
  type PhaseClockQueue,
  type ResolvePhaseJobData,
  type ResolveTrigger,
} from '@diplomacy/queues';
import { DelayedError, type Job } from 'bullmq';
import { and, eq, isNull } from 'drizzle-orm';
import Redis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import type { DiplomacyEmitter } from '../emitter.js';
import { createTestDb, deleteSeeded, type SeededGame, seedGame } from '../test/games.js';
import { createResolvePhaseHandler } from './resolve-phase.js';

interface Emitted {
  room: string;
  event: string;
  payload: unknown;
}

let db: DbClient;
let connection: Redis;
let clock: PhaseClockQueue;
let aiTurns: AiTurnsQueue;
let handle: ReturnType<typeof createResolvePhaseHandler>;
const seeded: SeededGame[] = [];
const emitted: Emitted[] = [];

const emitter = {
  to: (room: string) => ({
    emit: (event: string, payload: unknown) => {
      emitted.push({ room, event, payload });
    },
  }),
} as unknown as DiplomacyEmitter;

beforeAll(() => {
  db = createTestDb();
  connection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
  });
  // A throwaway prefix keeps these jobs away from a running dev worker.
  const prefix = `test-${randomUUID()}`;
  clock = createPhaseClockQueue(connection, { prefix });
  aiTurns = createAiTurnsQueue(connection, { prefix });
  handle = createResolvePhaseHandler({ db, clock, aiTurns, emitter });
});

beforeEach(() => {
  emitted.length = 0;
});

afterAll(async () => {
  await clock.obliterate({ force: true });
  await clock.close();
  await aiTurns.obliterate({ force: true });
  await aiTurns.close();
  connection.disconnect();
  await deleteSeeded(db, seeded);
  await db.$client.end();
});

describe('resolve-phase', () => {
  test('a passed deadline resolves the phase with defaults and opens the next one', async () => {
    const game = await seed({ humans: ['france', 'england', 'germany'] });
    await db.insert(orders).values({
      gameId: game.gameId,
      phaseId: game.phaseId,
      playerId: seatOf(game, 'france'),
      unit: 'par',
      action: 'move',
      orderData: { to: 'bur' },
    });

    await handle(job(game, 'deadline'));

    const [resolved] = await db.select().from(phases).where(eq(phases.id, game.phaseId));
    expect(resolved?.resolvedAt).not.toBeNull();

    // France's move plus a default hold for every other unit on the board.
    const written = await db.select().from(orders).where(eq(orders.phaseId, game.phaseId));
    expect(written).toHaveLength(22);
    expect(written.every((row) => row.result !== null)).toBe(true);
    expect(written.find((row) => row.unit === 'par')?.result).toBe('success');

    const next = await openPhase(game);
    expect(next).toMatchObject({ year: 1901, season: 'fall', phaseType: 'movement' });
    expect(next?.boardState.units).toContainEqual({
      type: 'army',
      owner: 'france',
      location: 'bur',
    });
    expect(next?.schedulerGen).toBe(0);
    expect(Math.abs((next?.deadlineAt.getTime() ?? 0) - Date.now() - 86_400_000)).toBeLessThan(
      10_000,
    );
    expect(await armedJobs(next?.id)).toEqual([`deadline-${next?.id}-0`]);
    // Every power has a decision in a movement phase, so each AI seat gets a turn.
    const turns = await aiTurns.getJobs(['delayed']);
    expect(
      turns
        .filter((entry) => entry.data.phaseId === next?.id)
        .map((entry) => entry.data.power)
        .sort(),
    ).toEqual(['austria', 'italy', 'russia', 'turkey']);

    const announced = emitted.find((entry) => entry.event === 'phase:resolved');
    expect(announced).toMatchObject({
      room: `game:${game.gameId}`,
      payload: {
        gameId: game.gameId,
        resolvedPhaseId: game.phaseId,
        results: { par: 'success' },
        nextPhase: { id: next?.id, phaseType: 'movement', resolvedAt: null },
      },
    });
  });

  test('a human with a decision who neither ordered nor readied missed the phase', async () => {
    const game = await seed({ humans: ['france', 'england', 'germany'] });
    await markReady(game, 'germany');
    await db.insert(orders).values({
      gameId: game.gameId,
      phaseId: game.phaseId,
      playerId: seatOf(game, 'france'),
      unit: 'par',
      action: 'hold',
      orderData: {},
    });

    await handle(job(game, 'deadline'));

    const seats = await db.select().from(players).where(eq(players.gameId, game.gameId));
    const afkOf = (power: Power) => seats.find((seat) => seat.power === power)?.afkCounter;
    expect([afkOf('france'), afkOf('england'), afkOf('germany'), afkOf('italy')]).toEqual([
      0, 1, 0, 0,
    ]);
    expect(eventsNamed('cd:changed')).toEqual([
      { gameId: game.gameId, playerId: seatOf(game, 'england'), afkCounter: 1, locked: false },
    ]);
  });

  test('being ready ends a run of missed phases, so only consecutive misses count', async () => {
    const game = await seed({
      humans: ['france', 'england', 'germany'],
      afkCounters: { england: 2 },
    });
    await markReady(game, 'england');

    await handle(job(game, 'deadline'));

    const [england] = await db
      .select()
      .from(players)
      .where(eq(players.id, seatOf(game, 'england')));
    expect(england).toMatchObject({ afkCounter: 0, locked: false });
    expect(eventsNamed('cd:changed')).toContainEqual({
      gameId: game.gameId,
      playerId: seatOf(game, 'england'),
      afkCounter: 0,
      locked: false,
    });
  });

  test('a next job that can’t be queued doesn’t undo or fail the resolution', async () => {
    const game = await seed({ humans: ['france', 'england', 'germany'] });
    const unreachable = {
      getJob: () => Promise.reject(new Error('redis unreachable')),
    } as unknown as PhaseClockQueue;

    await createResolvePhaseHandler({ db, clock: unreachable, aiTurns, emitter })(
      job(game, 'deadline'),
    );

    expect((await openPhase(game))?.id).not.toBe(game.phaseId);
    expect(eventsNamed('phase:resolved')).toHaveLength(1);
  });

  test('running the same job twice resolves the phase once', async () => {
    const game = await seed({ humans: ['france', 'england', 'germany'] });

    await handle(job(game, 'deadline'));
    await handle(job(game, 'deadline'));

    const all = await db.select().from(phases).where(eq(phases.gameId, game.gameId));
    expect(all).toHaveLength(2);
    expect(eventsNamed('phase:resolved')).toHaveLength(1);
  });

  test('a job from a replaced schedule does nothing', async () => {
    const game = await seed({ humans: ['france', 'england', 'germany'] });
    await db.update(phases).set({ schedulerGen: 1 }).where(eq(phases.id, game.phaseId));

    await handle(job(game, 'deadline', 0));

    expect((await openPhase(game))?.id).toBe(game.phaseId);
    expect(emitted).toEqual([]);
  });

  test('a deadline job that fires early waits for the deadline under the same job', async () => {
    const deadlineAt = new Date(Date.now() + 60_000);
    const game = await seed({ humans: ['france', 'england', 'germany'], deadlineAt });
    const early = job(game, 'deadline');

    await expect(handle(early, 'lock-token')).rejects.toBeInstanceOf(DelayedError);

    expect(early.moveToDelayed).toHaveBeenCalledWith(deadlineAt.getTime(), 'lock-token');
    expect((await openPhase(game))?.id).toBe(game.phaseId);
  });

  test('a grace job whose phase is no longer all ready re-arms the deadline', async () => {
    const game = await seed({
      humans: ['france', 'england', 'germany'],
      deadlineAt: new Date(Date.now() + 3_600_000),
    });

    await handle(job(game, 'grace'));

    expect((await openPhase(game))?.id).toBe(game.phaseId);
    expect(await armedJobs(game.phaseId)).toEqual([`deadline-${game.phaseId}-0`]);
  });

  test('a third missed phase locks the seat and abandons a game left with one active human', async () => {
    const game = await seed({ humans: ['france', 'england'], afkCounters: { england: 2 } });
    await markReady(game, 'france');

    await handle(job(game, 'deadline'));

    const [ended] = await db.select().from(games).where(eq(games.id, game.gameId));
    expect(ended).toMatchObject({ status: 'abandoned', winnerPower: null });
    expect(ended?.finishedAt).not.toBeNull();
    // Spring 1901's moves resolved into the board the game ended on, which is Fall 1901's.
    expect(ended?.finalBoardState).toMatchObject({ year: 1901, season: 'fall' });
    expect(await openPhase(game)).toBeUndefined();
    expect(eventsNamed('cd:changed')).toEqual([
      { gameId: game.gameId, playerId: seatOf(game, 'england'), afkCounter: 3, locked: true },
    ]);
    expect(eventsNamed('phase:resolved')).toMatchObject([{ nextPhase: null }]);
    expect(eventsNamed('game:ended')).toEqual([
      { gameId: game.gameId, status: 'abandoned', winnerPower: null },
    ]);
  });

  test('reaching 18 supply centers at the end of the year finishes the game', async () => {
    const game = await seed({ humans: ['germany', 'france', 'england'], board: germanSolo() });

    await handle(job(game, 'deadline'));

    const [finished] = await db.select().from(games).where(eq(games.id, game.gameId));
    expect(finished).toMatchObject({ status: 'finished', winnerPower: 'germany' });
    // No phase row holds the board the game ended on, so the game keeps it.
    expect(
      Object.values(finished?.finalBoardState?.supplyCenters ?? {}).filter(
        (owner) => owner === 'germany',
      ),
    ).toHaveLength(18);
    expect(await openPhase(game)).toBeUndefined();
    expect(eventsNamed('game:ended')).toEqual([
      { gameId: game.gameId, status: 'finished', winnerPower: 'germany' },
    ]);
  });
});

async function seed(options: Parameters<typeof seedGame>[1]): Promise<SeededGame> {
  const game = await seedGame(db, options);
  seeded.push(game);
  return game;
}

function job(game: SeededGame, trigger: ResolveTrigger, gen = 0) {
  const data: ResolvePhaseJobData = { gameId: game.gameId, phaseId: game.phaseId, trigger, gen };
  return {
    id: `test-${trigger}`,
    data,
    moveToDelayed: vi.fn(),
  } as unknown as Job<ResolvePhaseJobData> & { moveToDelayed: ReturnType<typeof vi.fn> };
}

function seatOf(game: SeededGame, power: Power): string {
  const seat = game.seats.get(power);
  if (!seat) {
    throw new Error(`no seat for ${power}`);
  }
  return seat;
}

async function markReady(game: SeededGame, power: Power) {
  await db.insert(phaseReadiness).values({
    gameId: game.gameId,
    phaseId: game.phaseId,
    playerId: seatOf(game, power),
    isReady: true,
  });
}

async function openPhase(game: SeededGame) {
  const [phase] = await db
    .select()
    .from(phases)
    .where(and(eq(phases.gameId, game.gameId), isNull(phases.resolvedAt)));
  return phase;
}

async function armedJobs(phaseId: string | undefined): Promise<string[]> {
  const jobs = await clock.getJobs(['delayed', 'waiting', 'prioritized']);
  return jobs.filter((entry) => entry.data.phaseId === phaseId).map((entry) => entry.id ?? '');
}

function eventsNamed(event: string): unknown[] {
  return emitted.filter((entry) => entry.event === event).map((entry) => entry.payload);
}

// A Fall 1905 retreat phase with nothing to retreat and German armies on 18 supply centers, so the
// end-of-year count crowns Germany.
function germanSolo(): BoardState {
  const centers = PROVINCE_CODES.filter((code) => CLASSIC_PROVINCES[code].supplyCenter).slice(
    0,
    18,
  );
  return {
    year: 1905,
    season: 'fall',
    phaseType: 'retreat',
    units: centers.map((location) => ({ type: 'army', owner: 'germany', location })),
    supplyCenters: {},
    dislodged: [],
    standoffs: [],
  };
}
