import { randomUUID } from 'node:crypto';

import { type DbClient, games } from '@diplomacy/db';
import {
  createPhaseClockQueue,
  PHASE_CLOCK_QUEUE_NAME,
  type PhaseClockQueue,
  RESOLVE_PHASE_JOB,
  resolveJobId,
} from '@diplomacy/queues';
import { Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createTestDb, deleteSeeded, type SeededGame, seedGame } from '../test/games.js';
import { createReconcilePhasesHandler, OVERDUE_AFTER_MS } from './reconcile-phases.js';

const prefix = `test-${randomUUID()}`;
let db: DbClient;
let connection: Redis;
let clock: PhaseClockQueue;
let reconcile: ReturnType<typeof createReconcilePhasesHandler>;
const seeded: SeededGame[] = [];

beforeAll(() => {
  db = createTestDb();
  connection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
  });
  clock = createPhaseClockQueue(connection, { prefix });
  reconcile = createReconcilePhasesHandler({ db, clock });
});

afterAll(async () => {
  await clock.obliterate({ force: true });
  await clock.close();
  connection.disconnect();
  await deleteSeeded(db, seeded);
  await db.$client.end();
});

describe('reconcile-phases', () => {
  test('arms an overdue phase that lost its job, once', async () => {
    const game = await seed(overdue());

    await reconcile();
    await reconcile();

    const jobs = await jobsFor(game.phaseId);
    expect(jobs.map((job) => job.id)).toEqual([`deadline-${game.phaseId}-0`]);
    expect(jobs[0]?.opts.delay).toBe(0);
  });

  test('pages past the first batch in a single run', async () => {
    const first = await seed(overdue());
    const second = await seed(overdue());

    await createReconcilePhasesHandler({ db, clock, pageSize: 1 })();

    expect((await jobsFor(first.phaseId)).map((job) => job.id)).toEqual([
      `deadline-${first.phaseId}-0`,
    ]);
    expect((await jobsFor(second.phaseId)).map((job) => job.id)).toEqual([
      `deadline-${second.phaseId}-0`,
    ]);
  });

  test('leaves phases that are not yet overdue alone', async () => {
    const justPassed = await seed(new Date(Date.now() - OVERDUE_AFTER_MS / 2));
    const upcoming = await seed(new Date(Date.now() + 3_600_000));

    await reconcile();

    expect(await jobsFor(justPassed.phaseId)).toEqual([]);
    expect(await jobsFor(upcoming.phaseId)).toEqual([]);
  });

  test('replaces a failed job that would otherwise block the re-arm', async () => {
    const game = await seed(overdue());
    const data = {
      gameId: game.gameId,
      phaseId: game.phaseId,
      trigger: 'deadline',
      gen: 0,
    } as const;
    const failing = new Worker(
      PHASE_CLOCK_QUEUE_NAME,
      async () => {
        throw new Error('database unavailable');
      },
      { connection, prefix },
    );
    const failed = new Promise<void>((resolve) => failing.once('failed', () => resolve()));
    await clock.add(RESOLVE_PHASE_JOB, data, { jobId: resolveJobId(data), attempts: 1 });
    await failed;
    await failing.close();

    await reconcile();

    const job = await clock.getJob(resolveJobId(data));
    expect(await job?.getState()).toBe('waiting');
  });

  test('leaves finished games alone', async () => {
    const game = await seed(overdue());
    await db.update(games).set({ status: 'finished' }).where(eq(games.id, game.gameId));

    await reconcile();

    expect(await jobsFor(game.phaseId)).toEqual([]);
  });
});

function overdue(): Date {
  return new Date(Date.now() - 5 * 365 * 86_400_000);
}

async function seed(deadlineAt: Date): Promise<SeededGame> {
  const game = await seedGame(db, { humans: ['france', 'england', 'germany'], deadlineAt });
  seeded.push(game);
  return game;
}

async function jobsFor(phaseId: string) {
  const jobs = await clock.getJobs(['delayed', 'waiting', 'prioritized', 'failed']);
  return jobs.filter((job) => job.data.phaseId === phaseId);
}
