import { randomUUID } from 'node:crypto';

import type { Game, GameDetail, ReadinessStatus } from '@diplomacy/contracts';
import { type DbClient, games, phases } from '@diplomacy/db';
import {
  AI_TURN_EARLIEST_MS,
  AI_TURN_LATEST_MS,
  createAiTurnsQueue,
  createPhaseClockQueue,
  GRACE_PERIOD_MS,
} from '@diplomacy/queues';
import { eq, inArray } from 'drizzle-orm';
import type Redis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { resetAuthRateLimits } from '../../../middleware/auth-rate-limits.js';
import { createPhaseClockConnection, initPhaseClock } from '../../../services/phase-clock.js';
import { createTestApp, registerAndVerify, type TestApp } from '../../../test/auth-client.js';
import {
  capturedEmails,
  makeTestCredentials,
  setupTestServices,
  teardownTestServices,
} from '../../../test/db.js';

type Client = Awaited<ReturnType<typeof registerAndVerify>>;

let db: DbClient;
let instance: TestApp;
let connection: Redis;
let queue: ReturnType<typeof createPhaseClockQueue>;
let aiTurns: ReturnType<typeof createAiTurnsQueue>;
const createdGameIds: string[] = [];

beforeAll(() => {
  db = setupTestServices();
  instance = createTestApp();
  connection = createPhaseClockConnection(process.env.REDIS_URL || 'redis://localhost:6379');
  // A throwaway prefix keeps these jobs apart from anything else using this Redis.
  const prefix = `test-${randomUUID()}`;
  queue = createPhaseClockQueue(connection, { prefix });
  aiTurns = createAiTurnsQueue(connection, { prefix });
  initPhaseClock({ clock: queue, aiTurns });
});

beforeEach(() => {
  capturedEmails.length = 0;
});

afterAll(async () => {
  initPhaseClock(undefined);
  await queue.obliterate({ force: true });
  await queue.close();
  await aiTurns.obliterate({ force: true });
  await aiTurns.close();
  connection.disconnect();
  if (createdGameIds.length > 0) {
    await db.delete(games).where(inArray(games.id, createdGameIds));
  }
  await teardownTestServices();
});

describe('phase clock', () => {
  test('starting a game arms the Spring 1901 deadline', async () => {
    const { gameId } = await startedGame(3);
    const phase = await currentPhase(gameId);

    const jobs = await armedJobs(phase.id);
    expect(jobs).toEqual([{ id: `deadline-${phase.id}-0`, gen: 0, delay: expect.any(Number) }]);
    expect(jobs[0]?.delay).toBeGreaterThan(86_400_000 - 10_000);
  });

  test('starting a game queues a turn for each AI power, a few minutes in', async () => {
    const { gameId } = await startedGame(3);
    const phase = await currentPhase(gameId);

    const turns = (await aiTurns.getJobs(['delayed'])).filter(
      (job) => job.data.phaseId === phase.id,
    );
    expect(turns).toHaveLength(4);
    for (const turn of turns) {
      expect(turn.opts.delay).toBeGreaterThanOrEqual(AI_TURN_EARLIEST_MS);
      expect(turn.opts.delay).toBeLessThanOrEqual(AI_TURN_LATEST_MS);
    }
  });

  test('the last player to ready swaps the deadline for grace until it ends, and un-ready re-arms it', async () => {
    const { gameId, clients } = await startedGame(7);
    const [first, ...others] = clients;
    const phase = await currentPhase(gameId);
    if (!first) {
      throw new Error('expected players');
    }

    for (const client of clients.slice(0, 6)) {
      await client.post(`/games/${gameId}/phases/${phase.id}/ready`);
    }
    // Six of seven ready: still the deadline, untouched.
    expect(await armedJobs(phase.id)).toEqual([
      { id: `deadline-${phase.id}-0`, gen: 0, delay: expect.any(Number) },
    ]);

    const openedAt = Date.now();
    await others.at(-1)?.post(`/games/${gameId}/phases/${phase.id}/ready`);
    const graced = await armedJobs(phase.id);
    expect(graced).toEqual([{ id: `grace-${phase.id}-1`, gen: 1, delay: expect.any(Number) }]);
    expect(Math.abs(GRACE_PERIOD_MS - (graced[0]?.delay ?? 0))).toBeLessThan(5_000);
    const inGrace = await currentPhase(gameId);
    expect(inGrace.schedulerGen).toBe(1);
    // The job and the stored end agree on when grace closes.
    expect(
      Math.abs((inGrace.graceEndsAt?.getTime() ?? 0) - (openedAt + GRACE_PERIOD_MS)),
    ).toBeLessThan(5_000);

    await first.delete(`/games/${gameId}/phases/${phase.id}/ready`);
    expect((await currentPhase(gameId)).graceEndsAt).toBeNull();
    const rearmed = await armedJobs(phase.id);
    expect(rearmed).toEqual([{ id: `deadline-${phase.id}-2`, gen: 2, delay: expect.any(Number) }]);
    // The original deadline, not a fresh 24 hours.
    const remaining = phase.deadlineAt.getTime() - Date.now();
    expect(Math.abs((rearmed[0]?.delay ?? 0) - remaining)).toBeLessThan(10_000);
  });

  test('a unanimous skip vote resolves immediately, still reporting when grace would have ended', async () => {
    const { gameId, clients } = await startedGame(7);
    const phase = await currentPhase(gameId);
    for (const client of clients) {
      await client.post(`/games/${gameId}/phases/${phase.id}/ready`);
    }
    let lastVote: ReadinessStatus | undefined;
    for (const client of clients) {
      lastVote = (await client.post(`/games/${gameId}/phases/${phase.id}/skip-grace`))
        .body as ReadinessStatus;
    }
    expect(await armedJobs(phase.id)).toEqual([
      { id: `immediate-${phase.id}-2`, gen: 2, delay: 0 },
    ]);
    // Grace is still on until the phase resolves, so its end isn't dropped.
    expect(lastVote).toMatchObject({ graceActive: true, graceEndsAt: expect.any(String) });
  });

  test('editing orders while grace runs re-arms the deadline', async () => {
    const { gameId, clients } = await startedGame(7);
    const [first] = clients;
    const phase = await currentPhase(gameId);
    for (const client of clients) {
      await client.post(`/games/${gameId}/phases/${phase.id}/ready`);
    }
    await first?.put(`/games/${gameId}/phases/${phase.id}/orders`, { orders: [] });
    expect(await armedJobs(phase.id)).toEqual([
      { id: `deadline-${phase.id}-2`, gen: 2, delay: expect.any(Number) },
    ]);
  });

  test('an unreachable Redis does not hold the request', async () => {
    // Nothing listens on this port, so the queue never becomes ready.
    const deadConnection = createPhaseClockConnection('redis://localhost:6390');
    deadConnection.on('error', () => {});
    const deadPrefix = `test-${randomUUID()}`;
    const deadQueue = createPhaseClockQueue(deadConnection, { prefix: deadPrefix });
    const deadTurns = createAiTurnsQueue(deadConnection, { prefix: deadPrefix });
    deadQueue.on('error', () => {});
    deadTurns.on('error', () => {});
    initPhaseClock({ clock: deadQueue, aiTurns: deadTurns });
    try {
      const startedAt = Date.now();
      const { gameId } = await startedGame(3);
      expect(Date.now() - startedAt).toBeLessThan(15_000);
      expect((await currentPhase(gameId)).schedulerGen).toBe(0);
    } finally {
      initPhaseClock({ clock: queue, aiTurns });
      deadConnection.disconnect();
    }
  }, 20_000);
});

async function armedJobs(phaseId: string) {
  const jobs = await queue.getJobs(['delayed', 'waiting', 'prioritized']);
  return jobs
    .filter((job) => job.data.phaseId === phaseId)
    .map((job) => ({ id: job.id, gen: job.data.gen, delay: job.opts.delay ?? 0 }));
}

async function currentPhase(gameId: string) {
  const [phase] = await db.select().from(phases).where(eq(phases.gameId, gameId));
  if (!phase) {
    throw new Error('expected a phase');
  }
  return phase;
}

async function signedInUser(): Promise<Client> {
  // Full games need more sign-ups than the per-IP registration limit allows in one test.
  resetAuthRateLimits();
  return registerAndVerify(instance, makeTestCredentials());
}

// A started game with `count` humans (3 to 7); AI powers fill the rest.
async function startedGame(count: number): Promise<{ gameId: string; clients: Client[] }> {
  const creator = await signedInUser();
  const game = (await creator.post('/games', { name: 'Clock test' })).body as Game;
  createdGameIds.push(game.id);
  const clients = [creator];
  for (let index = 1; index < count; index += 1) {
    const joiner = await signedInUser();
    await joiner.post(`/games/${game.id}/join`, {});
    clients.push(joiner);
  }
  if (count < 7) {
    await creator.post(`/games/${game.id}/start`);
  }
  const detail = (await creator.get(`/games/${game.id}`)).body as GameDetail;
  expect(detail.game.status).toBe('active');
  return { gameId: game.id, clients };
}
