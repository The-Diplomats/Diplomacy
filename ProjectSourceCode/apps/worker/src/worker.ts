import { LlmRateLimitError } from '@diplomacy/ai';
import {
  AI_TURNS_QUEUE_NAME,
  type AiTurnJobData,
  type BroadcastJobData,
  NOTIFICATIONS_QUEUE_NAME,
  PHASE_CLOCK_QUEUE_NAME,
  type PhaseClockJobData,
  RECONCILE_PHASES_JOB,
  RESOLVE_PHASE_JOB,
  type ResolvePhaseJobData,
  retryByErrorMs,
} from '@diplomacy/queues';
import { type ConnectionOptions, type Job, type Queue, Worker } from 'bullmq';

import { logger } from './log.js';

// Hosted Redis bills per command, and an idle worker polls on these timers. New jobs still
// wake the worker immediately; drainDelay only sets how often an empty queue re-polls.
const AI_TURNS_PER_MINUTE = 10;

const IDLE_POLLING = {
  drainDelay: 60,
  stalledInterval: 5 * 60_000,
};

interface WorkerOptions {
  connection: ConnectionOptions;
  handleBroadcast: (job: Job<BroadcastJobData>) => Promise<void>;
}

export function createWorker(options: WorkerOptions): Worker<BroadcastJobData> {
  return new Worker<BroadcastJobData>(
    NOTIFICATIONS_QUEUE_NAME,
    async (job) => {
      if (job.name === 'broadcast') {
        return options.handleBroadcast(job);
      }
      logger.warn({ jobName: job.name }, 'unknown job type, ignoring');
    },
    { connection: options.connection, ...IDLE_POLLING },
  );
}

interface PhaseClockWorkerOptions {
  connection: ConnectionOptions;
  handleResolve: (job: Job<ResolvePhaseJobData>, token?: string) => Promise<void>;
  handleReconcile: () => Promise<void>;
}

export function createPhaseClockWorker(
  options: PhaseClockWorkerOptions,
): Worker<PhaseClockJobData> {
  return new Worker<PhaseClockJobData>(
    PHASE_CLOCK_QUEUE_NAME,
    async (job, token) => {
      switch (job.name) {
        case RESOLVE_PHASE_JOB:
          return options.handleResolve(job as Job<ResolvePhaseJobData>, token);
        case RECONCILE_PHASES_JOB:
          return options.handleReconcile();
      }
      logger.warn({ jobName: job.name }, 'unknown job type, ignoring');
    },
    {
      connection: options.connection,
      // Phases of different games resolve independently; one phase's jobs serialize on its row lock.
      concurrency: 4,
      settings: { backoffStrategy: retryByErrorMs },
      ...IDLE_POLLING,
    },
  );
}

interface AiTurnsWorkerOptions {
  connection: ConnectionOptions;
  queue: Queue<AiTurnJobData>;
  handleAiTurn: (job: Job<AiTurnJobData>) => Promise<void>;
}

export function createAiTurnsWorker(options: AiTurnsWorkerOptions): Worker<AiTurnJobData> {
  return new Worker<AiTurnJobData>(
    AI_TURNS_QUEUE_NAME,
    async (job) => {
      try {
        await options.handleAiTurn(job);
      } catch (error) {
        if (error instanceof LlmRateLimitError) {
          // Pauses this queue for the provider's window and requeues the job without using an attempt.
          await options.queue.rateLimit(error.retryAfterMs);
          throw Worker.RateLimitError();
        }
        throw error;
      }
    },
    {
      connection: options.connection,
      // One turn at a time keeps bursts under the provider's per-minute limits.
      concurrency: 1,
      // Caps how many turns start a minute, not LLM calls: a turn makes up to 3 calls and they can
      // land in the next window. Groq's 429 and the queue.rateLimit pause below are what keep the
      // call rate within its limits; BullMQ only honors that pause across workers when a limiter
      // is set.
      limiter: { max: AI_TURNS_PER_MINUTE, duration: 60_000 },
      settings: { backoffStrategy: retryByErrorMs },
      ...IDLE_POLLING,
    },
  );
}
