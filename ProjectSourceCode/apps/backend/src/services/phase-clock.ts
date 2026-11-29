import {
  cancelResolution,
  type ClockChange,
  type createPhaseClockQueue,
  scheduleResolution,
  triggerDelayMs,
} from '@diplomacy/queues';
import Redis from 'ioredis';

import { logger } from '../log.js';

type PhaseClockQueue = ReturnType<typeof createPhaseClockQueue>;

// Long enough for a healthy Redis round trip, short enough that an outage doesn't hold requests.
const CLOCK_TIMEOUT_MS = 3_000;

export interface ClockPhase {
  readonly id: string;
  readonly gameId: string;
  readonly deadlineAt: Date;
}

// A clock change decided inside a transaction, applied to the queue once it commits.
export interface PendingClockChange {
  readonly phase: ClockPhase;
  readonly change: ClockChange;
  readonly previousGen: number;
  readonly nextGen: number;
}

let queue: PhaseClockQueue | undefined;

/**
 * The backend only adds and removes jobs, so its connection fails fast: with the offline queue
 * off, a command sent while Redis is unreachable rejects at once instead of waiting for a
 * reconnect, and the request carries on (BullMQ's recommended setting for producers).
 */
export function createPhaseClockConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
}

/** Without a queue (no REDIS_URL) the backend schedules nothing. */
export function initPhaseClock(clockQueue: PhaseClockQueue | undefined): void {
  queue = clockQueue;
}

/** Arms the deadline of a newly created phase, whose scheduler generation is `gen`. */
export async function armDeadline(phase: ClockPhase, gen: number): Promise<void> {
  await guarded(phase, async (clock) => {
    await scheduleResolution(
      clock,
      { gameId: phase.gameId, phaseId: phase.id, trigger: 'deadline', gen },
      triggerDelayMs('deadline', phase.deadlineAt),
    );
  });
}

/** Replaces the armed job after a readiness change flipped the trigger. */
export async function applyClockChange(pending: PendingClockChange): Promise<void> {
  const { phase, change, previousGen, nextGen } = pending;
  await guarded(phase, async (clock) => {
    const job = { gameId: phase.gameId, phaseId: phase.id };
    await cancelResolution(clock, { ...job, trigger: change.from, gen: previousGen });
    await scheduleResolution(
      clock,
      { ...job, trigger: change.to, gen: nextGen },
      triggerDelayMs(change.to, phase.deadlineAt),
    );
  });
}

// The database change has already committed, so a Redis failure or timeout is logged rather than
// failing the request; the phase still holds its deadline and scheduler generation in Postgres.
async function guarded(phase: ClockPhase, work: (clock: PhaseClockQueue) => Promise<void>) {
  if (!queue) {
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
    await Promise.race([work(queue), timeout]);
  } catch (err) {
    logger.error({ err, phaseId: phase.id, gameId: phase.gameId }, 'phase clock update failed');
  } finally {
    clearTimeout(timer);
  }
}
