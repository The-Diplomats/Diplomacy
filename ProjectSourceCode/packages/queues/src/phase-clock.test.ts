import { initialBoard } from '@diplomacy/adjudicator';
import { describe, expect, test } from 'vitest';

import {
  GRACE_PERIOD_MS,
  liveTrigger,
  PERMANENT_ERROR_ATTEMPTS,
  PHASE_CLOCK_BACKOFF,
  phaseClockBackoffMs,
  phaseDeadlineAt,
  planClockChange,
  resolveJobId,
  triggerDelayMs,
} from './phase-clock.js';
import { type ReadinessRow, type ReadinessSeat, summarizeReadiness } from './readiness.js';
import { isTransientError } from './retry.js';

const phase = { id: 'phase-1', gameId: 'game-1', boardState: initialBoard() };

const seats: ReadinessSeat[] = [
  { id: 'england', power: 'england', locked: false },
  { id: 'france', power: 'france', locked: false },
  { id: 'germany', power: 'germany', locked: true },
];

function summary(rows: ReadinessRow[]) {
  return summarizeReadiness(phase, seats, rows);
}

const ready = (playerId: string, skipGraceVote = false): ReadinessRow => ({
  playerId,
  isReady: true,
  skipGraceVote,
});

describe('liveTrigger', () => {
  test('arms the deadline until everyone who must act is ready', () => {
    expect(liveTrigger(summary([]))).toBe('deadline');
    expect(liveTrigger(summary([ready('england')]))).toBe('deadline');
  });

  test('arms grace once every unlocked player with a decision is ready', () => {
    // Germany is locked, so only England and France must act.
    expect(liveTrigger(summary([ready('england'), ready('france')]))).toBe('grace');
  });

  test('resolves immediately on a unanimous skip vote', () => {
    expect(liveTrigger(summary([ready('england', true), ready('france')]))).toBe('grace');
    expect(liveTrigger(summary([ready('england', true), ready('france', true)]))).toBe('immediate');
  });

  test('resolves at once when only locked seats have decisions', () => {
    const nobody = summarizeReadiness(phase, [], []);
    expect(liveTrigger(nobody)).toBe('immediate');
  });
});

describe('phaseDeadlineAt', () => {
  const now = new Date('2026-11-29T12:00:00Z');

  test('gives movement the full deadline and retreats and builds half', () => {
    expect(phaseDeadlineAt('movement', 86_400, now).toISOString()).toBe('2026-11-30T12:00:00.000Z');
    expect(phaseDeadlineAt('retreat', 86_400, now).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(phaseDeadlineAt('build', 3_601, now).toISOString()).toBe('2026-11-29T12:30:00.500Z');
  });
});

describe('phaseClockBackoffMs', () => {
  const unreachable = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

  test('retries an unreachable service forever, doubling from 5 s up to 5 minutes', () => {
    const ceilings = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000];
    [1, 2, 3, 4, 5, 6, 7, 500].forEach((attemptsMade, index) => {
      const delay = phaseClockBackoffMs(attemptsMade, PHASE_CLOCK_BACKOFF, unreachable);
      const ceiling = ceilings[index] ?? 0;
      // Jitter takes up to a fifth off, never adds.
      expect(delay).toBeLessThanOrEqual(ceiling);
      expect(delay).toBeGreaterThanOrEqual(ceiling * 0.8);
    });
  });

  test('stops retrying an error a retry won’t fix', () => {
    const bug = new TypeError("Cannot read properties of undefined (reading 'units')");
    const delays = [1, 2, 3, 4, 5].map((attemptsMade) =>
      phaseClockBackoffMs(attemptsMade, PHASE_CLOCK_BACKOFF, bug),
    );
    expect(delays.slice(0, 4).every((delay) => delay > 0)).toBe(true);
    expect(delays[PERMANENT_ERROR_ATTEMPTS - 1]).toBe(-1);
  });
});

describe('isTransientError', () => {
  test('knows an unreachable database or Redis, also when drizzle wraps it', () => {
    const deadlock = Object.assign(new Error('deadlock detected'), { code: '40P01' });
    const wrapped = new Error('Failed query: select ...', { cause: deadlock });
    expect(isTransientError(wrapped)).toBe(true);
    expect(isTransientError(Object.assign(new Error('too many'), { code: '53300' }))).toBe(true);
    expect(isTransientError(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isTransientError(new Error('Connection is closed.'))).toBe(true);
  });

  test('treats constraint violations and plain bugs as permanent', () => {
    expect(isTransientError(Object.assign(new Error('duplicate key'), { code: '23505' }))).toBe(
      false,
    );
    expect(isTransientError(new Error('Unknown power'))).toBe(false);
    expect(isTransientError(undefined)).toBe(false);
  });
});

describe('planClockChange', () => {
  test('swaps jobs only when the armed trigger changes', () => {
    const none = summary([]);
    const one = summary([ready('england')]);
    const both = summary([ready('england'), ready('france')]);
    expect(planClockChange(none, one)).toBeNull();
    expect(planClockChange(one, both)).toEqual({ from: 'deadline', to: 'grace' });
    expect(planClockChange(both, one)).toEqual({ from: 'grace', to: 'deadline' });
  });
});

describe('triggerDelayMs', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const deadline = new Date('2026-11-30T12:00:00Z');

  test('re-arms the original deadline instead of restarting it', () => {
    expect(triggerDelayMs('deadline', deadline, now)).toBe(86_400_000);
    expect(triggerDelayMs('deadline', new Date('2026-11-29T11:00:00Z'), now)).toBe(0);
  });

  test('gives grace its fixed window and skip no delay', () => {
    expect(triggerDelayMs('grace', deadline, now)).toBe(GRACE_PERIOD_MS);
    expect(triggerDelayMs('immediate', deadline, now)).toBe(0);
  });
});

test('resolveJobId includes the trigger and gen so a re-arm never collides', () => {
  const base = { gameId: 'game-1', phaseId: 'phase-1' };
  const ids = [
    resolveJobId({ ...base, trigger: 'deadline', gen: 0 }),
    resolveJobId({ ...base, trigger: 'grace', gen: 1 }),
    resolveJobId({ ...base, trigger: 'deadline', gen: 2 }),
  ];
  expect(new Set(ids).size).toBe(3);
  expect(ids.every((id) => !id.includes(':'))).toBe(true);
});
