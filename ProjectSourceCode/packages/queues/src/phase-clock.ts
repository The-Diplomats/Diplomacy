import type { PhaseType } from '@diplomacy/game-types';
import { type ConnectionOptions, Queue } from 'bullmq';

import { isGraceActive, isSkipUnanimous, type ReadinessSummary } from './readiness.js';
import { RETRY_BY_ERROR } from './retry.js';

export const PHASE_CLOCK_QUEUE_NAME = 'phase-clock';

export const RESOLVE_PHASE_JOB = 'resolve-phase';

// Arms phases open well past their deadline, which is what a lost job looks like. Runs daily, when
// the worker starts, and after the worker's Redis connection comes back.
export const RECONCILE_PHASES_JOB = 'reconcile-phases';

// Daily: a lost job is rare, and each run wakes a suspended Neon compute (DESIGN_DOC §10).
export const RECONCILE_INTERVAL_MS = 24 * 60 * 60_000;

export const GRACE_PERIOD_MS = 30_000;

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
    // retryByErrorMs decides when retries stop, so attempts never run out on their own; the
    // handler is idempotent (DESIGN_DOC §10). Workers must register it for this backoff type.
    // Failed jobs are kept as the dead-letter list the logs and runbook point to.
    defaultJobOptions: {
      attempts: Number.MAX_SAFE_INTEGER,
      backoff: { type: RETRY_BY_ERROR },
      removeOnComplete: true,
      removeOnFail: 1000,
    },
  });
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

/**
 * When grace closes after a clock change: a full window on entering it, null on leaving it for the
 * deadline. A unanimous skip keeps `current`, since grace stays active until the phase resolves.
 */
export function graceEndsAt(
  change: ClockChange,
  current: Date | null,
  now = new Date(),
): Date | null {
  switch (change.to) {
    case 'grace':
      return new Date(now.getTime() + GRACE_PERIOD_MS);
    case 'immediate':
      return current;
    case 'deadline':
      return null;
  }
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
// reset it, so un-readying can't be used to stall a phase. A re-armed grace window keeps its end
// the same way.
export function triggerDelayMs(
  trigger: ResolveTrigger,
  phase: { readonly deadlineAt: Date; readonly graceEndsAt: Date | null },
  now = new Date(),
): number {
  switch (trigger) {
    case 'immediate':
      return 0;
    case 'grace':
      return phase.graceEndsAt
        ? Math.max(0, phase.graceEndsAt.getTime() - now.getTime())
        : GRACE_PERIOD_MS;
    case 'deadline':
      return Math.max(0, phase.deadlineAt.getTime() - now.getTime());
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
 * Replaces the armed job after a readiness change flipped the trigger: the old job at
 * `previousGen` goes, the new trigger is armed at `nextGen`, which the change already committed.
 */
export async function swapResolution(
  queue: PhaseClockQueue,
  phase: {
    readonly id: string;
    readonly gameId: string;
    readonly deadlineAt: Date;
    readonly graceEndsAt: Date | null;
  },
  change: ClockChange,
  previousGen: number,
  nextGen: number,
): Promise<void> {
  const job = { gameId: phase.gameId, phaseId: phase.id };
  await cancelResolution(queue, { ...job, trigger: change.from, gen: previousGen });
  await scheduleResolution(
    queue,
    { ...job, trigger: change.to, gen: nextGen },
    triggerDelayMs(change.to, phase),
  );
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
