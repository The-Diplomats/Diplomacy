import { type ConnectionOptions, Queue } from 'bullmq';

import { isGraceActive, isSkipUnanimous, type ReadinessSummary } from './readiness.js';

export const PHASE_CLOCK_QUEUE_NAME = 'phase-clock';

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

export interface ClockChange {
  readonly from: ResolveTrigger;
  readonly to: ResolveTrigger;
}

export function createPhaseClockQueue(
  connection: ConnectionOptions,
  options: { prefix?: string } = {},
): Queue<ResolvePhaseJobData> {
  return new Queue<ResolvePhaseJobData>(PHASE_CLOCK_QUEUE_NAME, {
    connection,
    prefix: options.prefix,
    // A transient failure mid-resolution is retried; the handler is idempotent (DESIGN_DOC §10).
    // Finished jobs are dropped to keep Redis small; recent failures stay for inspection.
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: 1000,
    },
  });
}

/**
 * The gen is part of the id so a re-armed job never collides with one BullMQ still holds, even
 * while that older job is running (DESIGN_DOC §10).
 */
export function resolveJobId({ trigger, phaseId, gen }: ResolvePhaseJobData): string {
  return `${trigger}-${phaseId}-${gen}`;
}

/** The trigger that should be armed for the phase in its current readiness state. */
export function liveTrigger(summary: ReadinessSummary): ResolveTrigger {
  if (isSkipUnanimous(summary)) {
    return 'immediate';
  }
  return isGraceActive(summary) ? 'grace' : 'deadline';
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
  queue: Queue<ResolvePhaseJobData>,
  data: ResolvePhaseJobData,
  delayMs: number,
): Promise<void> {
  await queue.add('resolve-phase', data, { jobId: resolveJobId(data), delay: delayMs });
}

/**
 * Best effort: a job already running can't be removed, and the worker drops it anyway because its
 * gen no longer matches.
 */
export async function cancelResolution(
  queue: Queue<ResolvePhaseJobData>,
  data: ResolvePhaseJobData,
): Promise<void> {
  try {
    await queue.remove(resolveJobId(data));
  } catch {
    // Locked by a worker; the gen check covers it.
  }
}
