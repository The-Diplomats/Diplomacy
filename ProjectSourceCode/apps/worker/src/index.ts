import { createDbClient } from '@diplomacy/db';
import {
  createAiTurnsQueue,
  createPhaseClockQueue,
  isTransientError,
  RECONCILE_INTERVAL_MS,
  RECONCILE_PHASES_JOB,
  requestReconcile,
} from '@diplomacy/queues';
import Redis from 'ioredis';

import { setupAi } from './ai/setup.js';
import { createEmitter } from './emitter.js';
import { createAiTurnHandler } from './handlers/ai-take-turn.js';
import { createBroadcastHandler } from './handlers/broadcast.js';
import { createReconcilePhasesHandler } from './handlers/reconcile-phases.js';
import { createResolvePhaseHandler } from './handlers/resolve-phase.js';
import { logger } from './log.js';
import { createAiTurnsWorker, createPhaseClockWorker, createWorker } from './worker.js';

const redisUrl = process.env.REDIS_URL;
const databaseUrl = process.env.DATABASE_URL;

if (!redisUrl?.trim()) {
  logger.error('REDIS_URL is required');
  process.exit(1);
}
if (!databaseUrl?.trim()) {
  logger.error('DATABASE_URL is required');
  process.exit(1);
}

const bullmqConnection = new Redis(redisUrl, { maxRetriesPerRequest: null });
// Plain commands: the Socket.IO emitter and the LLM token budget.
const commandConnection = new Redis(redisUrl);
const db = createDbClient(databaseUrl);

const ai = await setupAi(process.env, commandConnection).catch((err: unknown) => {
  logger.error({ err }, 'AI setup failed');
  process.exit(1);
});
if (ai.mode === 'disabled') {
  logger.warn('LLM_API_KEY not set and MOCK_AI off: AI turns will use phase-default orders');
}

const emitter = createEmitter(commandConnection);
const handleBroadcast = createBroadcastHandler(emitter);
const worker = createWorker({
  connection: bullmqConnection,
  handleBroadcast,
});
const aiTurnsQueue = createAiTurnsQueue(bullmqConnection);
const clockQueue = createPhaseClockQueue(bullmqConnection);
const aiTurnsWorker = createAiTurnsWorker({
  connection: bullmqConnection,
  queue: aiTurnsQueue,
  handleAiTurn: createAiTurnHandler({ db, llm: ai.llm, clock: clockQueue, emitter }),
});
const clockWorker = createPhaseClockWorker({
  connection: bullmqConnection,
  handleResolve: createResolvePhaseHandler({
    db,
    clock: clockQueue,
    aiTurns: aiTurnsQueue,
    emitter,
  }),
  handleReconcile: createReconcilePhasesHandler({ db, clock: clockQueue }),
});

// Reconcile daily, when the worker starts, and whenever its Redis connection comes back. Redis
// may have lost its data by then, the daily schedule included, so both moments register it again.
reconcileClock('startup');
let clockReconnecting = false;
bullmqConnection.on('reconnecting', () => {
  clockReconnecting = true;
});
bullmqConnection.on('ready', () => {
  if (!clockReconnecting) {
    return;
  }
  clockReconnecting = false;
  reconcileClock('redis reconnected');
});

for (const queueWorker of [worker, aiTurnsWorker, clockWorker]) {
  queueWorker.on('completed', (job) => {
    logger.info({ jobId: job.id, jobName: job.name }, 'job completed');
  });

  // BullMQ reports every failed attempt; finishedOn is set only once it stops retrying.
  queueWorker.on('failed', (job, err) => {
    const context = { jobId: job?.id, jobName: job?.name, attemptsMade: job?.attemptsMade, err };
    if (job?.finishedOn) {
      logger.error(context, 'job failed and will not be retried');
    } else {
      logger.warn(context, 'job attempt failed; retrying');
    }
  });

  queueWorker.on('error', (err) => {
    logger.error({ err }, 'worker error');
  });
}

// BullMQ re-emits connection errors on every queue, which the connection listener below already
// logs; without a listener a queue prints them to stderr. Anything else a queue reports is logged.
for (const queue of [aiTurnsQueue, clockQueue]) {
  queue.on('error', (err) => {
    if (!isTransientError(err)) {
      logger.error({ err, queue: queue.name }, 'queue error');
    }
  });
}

bullmqConnection.on('error', (err) => {
  logger.error({ err }, 'bullmq redis connection error');
});

commandConnection.on('error', (err) => {
  logger.error({ err }, 'command redis connection error');
});

logger.info(
  { aiMode: ai.mode },
  'worker started, waiting for notifications, ai-turns and phase-clock jobs',
);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, 'worker shutting down');

  const forceExit = setTimeout(() => {
    logger.error('shutdown timeout exceeded, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  try {
    await Promise.all([worker.close(), aiTurnsWorker.close(), clockWorker.close()]);
    await Promise.all([aiTurnsQueue.close(), clockQueue.close()]);
    ai.close();
    await db.$client.end();
    commandConnection.disconnect();
    bullmqConnection.disconnect();
    clearTimeout(forceExit);
    logger.info('worker shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'worker shutdown error');
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

// Registers the daily schedule (upserting by name keeps one however many workers start) and
// queues a reconcile now.
function reconcileClock(reason: string): void {
  const schedule = clockQueue.upsertJobScheduler(
    RECONCILE_PHASES_JOB,
    { every: RECONCILE_INTERVAL_MS },
    { name: RECONCILE_PHASES_JOB, data: {} },
  );
  Promise.all([schedule, requestReconcile(clockQueue)]).catch((err: unknown) => {
    logger.error({ err, reason }, 'requesting a phase clock reconcile failed');
  });
}
