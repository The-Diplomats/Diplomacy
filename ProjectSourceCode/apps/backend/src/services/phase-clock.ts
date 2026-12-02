import type { Power } from '@diplomacy/game-types';
import {
  type AiTurnsQueue,
  type ClockChange,
  type PhaseClockQueue,
  queueAiTurns,
  scheduleResolution,
  swapResolution,
  triggerDelayMs,
} from '@diplomacy/queues';
import Redis from 'ioredis';

import { logger } from '../log.js';

// Long enough for a healthy Redis round trip, short enough that an outage doesn't hold requests.
const CLOCK_TIMEOUT_MS = 3_000;

export interface ClockPhase {
  readonly id: string;
  readonly gameId: string;
  readonly deadlineAt: Date;
  readonly graceEndsAt: Date | null;
  readonly schedulerGen: number;
}

// A clock change decided inside a transaction, applied to the queue once it commits.
export interface PendingClockChange {
  readonly phase: ClockPhase;
  readonly change: ClockChange;
  readonly previousGen: number;
  readonly nextGen: number;
}

export interface ClockQueues {
  readonly clock: PhaseClockQueue;
  readonly aiTurns: AiTurnsQueue;
}

let queues: ClockQueues | undefined;

/**
 * The backend only adds and removes jobs, so its connection fails fast: with the offline queue
 * off, a command sent while Redis is unreachable rejects at once instead of waiting for a
 * reconnect, and the request carries on (BullMQ's recommended setting for producers).
 */
export function createPhaseClockConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
}

/** Without queues (no REDIS_URL) the backend schedules nothing. */
export function initPhaseClock(clockQueues: ClockQueues | undefined): void {
  queues = clockQueues;
}

/** Arms the deadline of a phase that just opened and queues a turn for each AI power in it. */
export async function openPhase(phase: ClockPhase, aiPowers: readonly Power[]): Promise<void> {
  await guarded(phase, async ({ clock, aiTurns }) => {
    await scheduleResolution(
      clock,
      { gameId: phase.gameId, phaseId: phase.id, trigger: 'deadline', gen: phase.schedulerGen },
      triggerDelayMs('deadline', phase),
    );
    await queueAiTurns(aiTurns, phase, aiPowers);
  });
}

/** Replaces the armed job after a readiness change flipped the trigger. */
export async function applyClockChange(pending: PendingClockChange): Promise<void> {
  const { phase, change, previousGen, nextGen } = pending;
  await guarded(phase, async ({ clock }) => {
    await swapResolution(clock, phase, change, previousGen, nextGen);
  });
}

// The database change has already committed, so a Redis failure or timeout is logged rather than
// failing the request. The phase keeps its deadline and scheduler generation in Postgres, and the
// worker's reconcile arms it once it is overdue (DESIGN_DOC §10); an AI turn that wasn't queued
// leaves that power to the phase defaults.
async function guarded(phase: ClockPhase, work: (clockQueues: ClockQueues) => Promise<void>) {
  if (!queues) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`phase clock call took over ${CLOCK_TIMEOUT_MS} ms`)),
      CLOCK_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([work(queues), timeout]);
  } catch (err) {
    logger.error({ err, phaseId: phase.id, gameId: phase.gameId }, 'phase clock update failed');
  } finally {
    clearTimeout(timer);
  }
}
