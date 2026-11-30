import type { Power } from '@diplomacy/game-types';
import { type ConnectionOptions, Queue } from 'bullmq';

import { RETRY_BY_ERROR } from './retry.js';

// Separate from game-clock jobs so throttling AI turns never delays a phase deadline.
export const AI_TURNS_QUEUE_NAME = 'ai-turns';

export const AI_TURN_JOB = 'ai-take-turn';

// An AI moves at a random moment this long after its phase opens: not instantly, so it doesn't
// read as a bot, and soon, so humans who are done early don't wait on it. Spreading the turns of
// one phase also keeps them under the provider's per-minute token limit.
export const AI_TURN_EARLIEST_MS = 60_000;
export const AI_TURN_LATEST_MS = 10 * 60_000;

// Room left before the deadline for the turn's LLM attempts and a rate-limit pause.
export const AI_TURN_DEADLINE_BUFFER_MS = 5 * 60_000;

export interface AiTurnJobData {
  gameId: string;
  phaseId: string;
  power: Power;
}

export type AiTurnsQueue = Queue<AiTurnJobData>;

export function createAiTurnsQueue(
  connection: ConnectionOptions,
  options: { prefix?: string } = {},
): AiTurnsQueue {
  return new Queue<AiTurnJobData>(AI_TURNS_QUEUE_NAME, {
    connection,
    prefix: options.prefix,
    // A bad LLM answer is retried inside the turn and ends in default orders, so an attempt fails
    // only when the database or Redis does, and that is retried until it is back (retryByErrorMs).
    // Until the turn commits the phase can't end early; once it resolves, the turn does nothing.
    defaultJobOptions: {
      attempts: Number.MAX_SAFE_INTEGER,
      backoff: { type: RETRY_BY_ERROR },
      removeOnComplete: true,
      removeOnFail: 1000,
    },
  });
}

/** One AI turn per game, power and phase, so a duplicate enqueue is a no-op. */
export function aiTurnJobId({ gameId, phaseId, power }: AiTurnJobData): string {
  return `ai-take-turn-${gameId}-${power}-${phaseId}`;
}

/**
 * A random delay in the AI turn window, pulled in so the turn still finishes before a short
 * deadline; at once when there is no room left.
 */
export function aiTurnDelayMs(deadlineAt: Date, now = new Date(), random = Math.random): number {
  const latest = Math.min(
    AI_TURN_LATEST_MS,
    deadlineAt.getTime() - now.getTime() - AI_TURN_DEADLINE_BUFFER_MS,
  );
  const earliest = Math.min(AI_TURN_EARLIEST_MS, latest);
  return Math.max(0, Math.round(earliest + random() * (latest - earliest)));
}

/** Queues a turn for each AI power with a decision in a phase that just opened. */
export async function queueAiTurns(
  queue: AiTurnsQueue,
  phase: { readonly id: string; readonly gameId: string; readonly deadlineAt: Date },
  powers: readonly Power[],
): Promise<void> {
  await Promise.all(
    powers.map((power) => {
      const data = { gameId: phase.gameId, phaseId: phase.id, power };
      return queue.add(AI_TURN_JOB, data, {
        jobId: aiTurnJobId(data),
        delay: aiTurnDelayMs(phase.deadlineAt),
      });
    }),
  );
}
