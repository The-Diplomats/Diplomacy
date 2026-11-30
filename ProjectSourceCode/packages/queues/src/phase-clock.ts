import type { PhaseType } from '@diplomacy/game-types';
import { type ConnectionOptions, Queue } from 'bullmq';

import { isGraceActive, isSkipUnanimous, type ReadinessSummary } from './readiness.js';
import { isTransientError } from './retry.js';

export const PHASE_CLOCK_QUEUE_NAME = 'phase-clock';

export const RESOLVE_PHASE_JOB = 'resolve-phase';

// Arms phases open well past their deadline, which is what a lost job looks like. Runs daily, when
// the worker starts, and after the worker's Redis connection comes back.
export const RECONCILE_PHASES_JOB = 'reconcile-phases';

// Daily: a lost job is rare, and each run wakes a suspended Neon compute (DESIGN_DOC §10).
export const RECONCILE_INTERVAL_MS = 24 * 60 * 60_000;

export const GRACE_PERIOD_MS = 30_000;

// Retries depend on the error (phaseClockBackoffMs): an unreachable service is retried until it
// returns, anything else a few times before the job fails.
export const PHASE_CLOCK_BACKOFF = 'by-error';
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;
// Each delay is drawn from its last 20%, so jobs that failed together don't all retry together.
const RETRY_JITTER = 0.2;
// Attempts allowed for an error a retry won't fix, before the job fails and is logged.
export const PERMANENT_ERROR_ATTEMPTS = 5;

// What fires the resolve job: the phase deadline, the end of the grace window after everyone who
// must act is ready, or a unanimous vote to skip that window.
export type ResolveTrigger = 'deadline' | 'grace' | 'immediate';

export interface ResolvePhaseJobData {
  gameId: string;
  phaseId: string;
  trigger: ResolveTrigger;
  // phases.scheduler_gen when the job was queued; the worker ignores a job whose gen is stale.
  gen: number;
}

export type ReconcilePhasesJobData = Record<string, never>;

export type PhaseClockJobData = ResolvePhaseJobData | ReconcilePhasesJobData;

export type PhaseClockQueue = Queue<PhaseClockJobData>;

export interface ClockChange {
  readonly from: ResolveTrigger;
  readonly to: ResolveTrigger;
}

export function createPhaseClockQueue(
  connection: ConnectionOptions,
  options: { prefix?: string } = {},
): PhaseClockQueue {
  return new Queue<PhaseClockJobData>(PHASE_CLOCK_QUEUE_NAME, {
    connection,
    prefix: options.prefix,
    // phaseClockBackoffMs decides when retries stop, so attempts never run out on their own; the
    // handler is idempotent (DESIGN_DOC §10). Workers must register it for this backoff type.
    // Failed jobs are kept as the dead-letter list the logs and runbook point to.
    defaultJobOptions: {
      attempts: Number.MAX_SAFE_INTEGER,
      backoff: { type: PHASE_CLOCK_BACKOFF },
      removeOnComplete: true,
      removeOnFail: 1000,
    },
  });
}

/**
 * BullMQ backoff for phase-clock jobs, given how many attempts have failed and the last error.
 * A transient error (database or Redis unreachable, deadlock) is retried indefinitely: the
 * attempt fails before doing work, so it costs almost nothing, and the job finishes once the
 * service is back. Any other error is a bug or bad data that retrying won't fix and every attempt
 * would wake the database for, so after PERMANENT_ERROR_ATTEMPTS it returns -1 and BullMQ fails
 * the job. Delays run 5 s, doubling, capped at 5 minutes, with jitter.
 */
export function phaseClockBackoffMs(attemptsMade: number, _type?: string, err?: Error): number {
  if (!isTransientError(err) && attemptsMade >= PERMANENT_ERROR_ATTEMPTS) {
    return -1;
  }
  const delay = Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, attemptsMade - 1), MAX_RETRY_MS);
  return Math.round(delay * (1 - RETRY_JITTER * Math.random()));
}

export async function requestReconcile(queue: PhaseClockQueue): Promise<void> {
  await queue.add(RECONCILE_PHASES_JOB, {});
}

/**
 * The gen is part of the id so a re-armed job never collides with one BullMQ still holds, even
 * while that older job is running (DESIGN_DOC §10).
 */
export function resolveJobId({ trigger, phaseId, gen }: ResolvePhaseJobData): string {
  return `${trigger}-${phaseId}-${gen}`;
}

/**
 * The trigger that should be armed for the phase in its current readiness state. A phase whose
 * only decisions belong to locked seats resolves at once: defaults stand in for them, and nobody
 * else can join the affected set later.
 */
export function liveTrigger(summary: ReadinessSummary): ResolveTrigger {
  if (summary.affected.size === 0 || isSkipUnanimous(summary)) {
    return 'immediate';
  }
  return isGraceActive(summary) ? 'grace' : 'deadline';
}

/** When a phase created at `now` must resolve: retreats and builds get half a movement deadline. */
export function phaseDeadlineAt(
  phaseType: PhaseType,
  movementDeadlineSeconds: number,
  now = new Date(),
): Date {
  const seconds = phaseType === 'movement' ? movementDeadlineSeconds : movementDeadlineSeconds / 2;
  return new Date(now.getTime() + seconds * 1000);
}

/** The job swap a readiness change calls for, or null when the armed trigger stays the same. */
export function planClockChange(
  before: ReadinessSummary,
  after: ReadinessSummary,
): ClockChange | null {
  const from = liveTrigger(before);
  const to = liveTrigger(after);
  return from === to ? null : { from, to };
}

// A re-armed deadline keeps its original time: leaving grace pauses the deadline, it doesn't
// reset it, so un-readying can't be used to stall a phase.
export function triggerDelayMs(
  trigger: ResolveTrigger,
  deadlineAt: Date,
  now = new Date(),
): number {
  switch (trigger) {
    case 'immediate':
      return 0;
    case 'grace':
      return GRACE_PERIOD_MS;
    case 'deadline':
      return Math.max(0, deadlineAt.getTime() - now.getTime());
  }
}

export async function scheduleResolution(
  queue: PhaseClockQueue,
  data: ResolvePhaseJobData,
  delayMs: number,
): Promise<void> {
  await queue.add(RESOLVE_PHASE_JOB, data, { jobId: resolveJobId(data), delay: delayMs });
}

/**
 * Arms `data` unless a job with its id is still pending or running; returns whether it armed one.
 * BullMQ keeps failed jobs, and their id would swallow a plain add, so a failed one is replaced.
 */
export async function ensureResolution(
  queue: PhaseClockQueue,
  data: ResolvePhaseJobData,
  delayMs: number,
): Promise<boolean> {
  const existing = await queue.getJob(resolveJobId(data));
  if (existing) {
    if (!(await existing.isFailed())) {
      return false;
    }
    await existing.remove();
  }
  await scheduleResolution(queue, data, delayMs);
  return true;
}

/**
 * Best effort: a job already running can't be removed, and the worker drops it anyway because its
 * gen no longer matches.
 */
export async function cancelResolution(
  queue: PhaseClockQueue,
  data: ResolvePhaseJobData,
): Promise<void> {
  try {
    await queue.remove(resolveJobId(data));
  } catch {
    // Locked by a worker; the gen check covers it.
  }
}
