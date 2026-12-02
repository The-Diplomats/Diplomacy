import { initialBoard } from '@diplomacy/adjudicator';
import { describe, expect, test } from 'vitest';

import { AI_TURN_DEADLINE_BUFFER_MS, aiTurnDelayMs } from './ai-turns.js';
import {
  GRACE_PERIOD_MS,
  graceEndsAt,
  liveTrigger,
  phaseDeadlineAt,
  planClockChange,
  resolveJobId,
  triggerDelayMs,
} from './phase-clock.js';
import {
  aiPowersToAct,
  readinessCounts,
  type ReadinessRow,
  type ReadinessSeat,
  summarizeReadiness,
} from './readiness.js';
import {
  isTransientError,
  PERMANENT_ERROR_ATTEMPTS,
  RETRY_BY_ERROR,
  retryByErrorMs,
} from './retry.js';

const phase = { id: 'phase-1', gameId: 'game-1', boardState: initialBoard(), graceEndsAt: null };

const seats: ReadinessSeat[] = [
  { id: 'england', power: 'england', locked: false, isAi: false },
  { id: 'france', power: 'france', locked: false, isAi: false },
  { id: 'germany', power: 'germany', locked: true, isAi: false },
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

  test('counts a ready AI as voting to skip once grace opens, not before', () => {
    const withAi = [...seats, { id: 'italy', power: 'italy' as const, locked: false, isAi: true }];
    const aiOnly = summarizeReadiness(phase, withAi, [ready('italy')]);
    expect(aiOnly.skipGraceVoters.size).toBe(0);
    const rows = [ready('england', true), ready('france', true), ready('italy')];
    expect(liveTrigger(summarizeReadiness(phase, withAi, rows))).toBe('immediate');
  });

  test('resolves at once when only locked seats have decisions', () => {
    const nobody = summarizeReadiness(phase, [], []);
    expect(liveTrigger(nobody)).toBe('immediate');
  });
});

describe('aiPowersToAct', () => {
  test('lists the unlocked AI powers with a decision', () => {
    const withAi: ReadinessSeat[] = [
      ...seats,
      { id: 'italy', power: 'italy', locked: false, isAi: true },
      { id: 'turkey', power: 'turkey', locked: true, isAi: true },
    ];
    expect(aiPowersToAct(summarizeReadiness(phase, withAi, []), withAi)).toEqual(['italy']);
  });
});

describe('aiTurnDelayMs', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

  test('picks a moment between 1 and 10 minutes after the phase opens', () => {
    expect(aiTurnDelayMs(inHours(24), now, () => 0)).toBe(60_000);
    expect(aiTurnDelayMs(inHours(24), now, () => 1)).toBe(600_000);
  });

  test('leaves the buffer before a short deadline, and goes at once without room', () => {
    const inEightMinutes = new Date(now.getTime() + 8 * 60_000);
    expect(aiTurnDelayMs(inEightMinutes, now, () => 1)).toBe(
      8 * 60_000 - AI_TURN_DEADLINE_BUFFER_MS,
    );
    expect(aiTurnDelayMs(new Date(now.getTime() + 60_000), now, () => 0.5)).toBe(0);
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

describe('retryByErrorMs', () => {
  const unreachable = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

  test('retries an unreachable service forever, doubling from 5 s up to 5 minutes', () => {
    const ceilings = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000];
    [1, 2, 3, 4, 5, 6, 7, 500].forEach((attemptsMade, index) => {
      const delay = retryByErrorMs(attemptsMade, RETRY_BY_ERROR, unreachable);
      const ceiling = ceilings[index] ?? 0;
      // Jitter takes up to a fifth off, never adds.
      expect(delay).toBeLessThanOrEqual(ceiling);
      expect(delay).toBeGreaterThanOrEqual(ceiling * 0.8);
    });
  });

  test('stops retrying an error a retry won’t fix', () => {
    const bug = new TypeError("Cannot read properties of undefined (reading 'units')");
    const delays = [1, 2, 3, 4, 5].map((attemptsMade) =>
      retryByErrorMs(attemptsMade, RETRY_BY_ERROR, bug),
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
  const clock = { deadlineAt: new Date('2026-11-30T12:00:00Z'), graceEndsAt: null };

  test('re-arms the original deadline instead of restarting it', () => {
    expect(triggerDelayMs('deadline', clock, now)).toBe(86_400_000);
    const passed = { ...clock, deadlineAt: new Date('2026-11-29T11:00:00Z') };
    expect(triggerDelayMs('deadline', passed, now)).toBe(0);
  });

  test('runs grace to its stored end, or a full window when none is stored, and skips at once', () => {
    const inGrace = { ...clock, graceEndsAt: new Date('2026-11-29T12:00:10Z') };
    expect(triggerDelayMs('grace', inGrace, now)).toBe(10_000);
    expect(triggerDelayMs('grace', clock, now)).toBe(GRACE_PERIOD_MS);
    expect(triggerDelayMs('immediate', clock, now)).toBe(0);
  });
});

test('graceEndsAt opens a full window, keeps it through a unanimous skip, and clears on leaving', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const open = new Date(now.getTime() + GRACE_PERIOD_MS);
  expect(graceEndsAt({ from: 'deadline', to: 'grace' }, null, now)).toEqual(open);
  expect(graceEndsAt({ from: 'grace', to: 'immediate' }, open, now)).toEqual(open);
  expect(graceEndsAt({ from: 'grace', to: 'deadline' }, open, now)).toBeNull();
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

test('readinessCounts reports when grace ends only while grace is open', () => {
  const graceEnd = new Date('2026-11-29T12:00:30Z');
  const timed = { ...phase, graceEndsAt: graceEnd };
  const open = summarizeReadiness(timed, seats, [ready('england'), ready('france')]);
  expect(readinessCounts(open)).toMatchObject({
    graceActive: true,
    graceEndsAt: graceEnd.toISOString(),
  });
  const closed = summarizeReadiness(timed, seats, [ready('england')]);
  expect(readinessCounts(closed)).toMatchObject({ graceActive: false, graceEndsAt: null });
});
