import { initialBoard } from '@diplomacy/adjudicator';
import { describe, expect, test } from 'vitest';

import {
  GRACE_PERIOD_MS,
  liveTrigger,
  planClockChange,
  resolveJobId,
  triggerDelayMs,
} from './phase-clock.js';
import { type ReadinessRow, type ReadinessSeat, summarizeReadiness } from './readiness.js';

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

  test('never opens grace when nobody has to act', () => {
    const nobody = summarizeReadiness(phase, [], []);
    expect(liveTrigger(nobody)).toBe('deadline');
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
