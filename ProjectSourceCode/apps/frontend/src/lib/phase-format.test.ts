import { describe, expect, test } from 'vitest';

import { phaseLabel, timeLeft } from './phase-format';

describe('phaseLabel', () => {
  test('names the season, year and phase', () => {
    expect(phaseLabel({ year: 1901, season: 'spring', phaseType: 'movement' })).toBe(
      'Spring 1901 · Movement',
    );
    expect(phaseLabel({ year: 1903, season: 'fall', phaseType: 'retreat' })).toBe(
      'Fall 1903 · Retreats',
    );
  });

  test('calls a build phase winter, though it is stored as fall', () => {
    expect(phaseLabel({ year: 1902, season: 'fall', phaseType: 'build' })).toBe(
      'Winter 1902 · Builds',
    );
  });
});

describe('timeLeft', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const inMs = (ms: number) => new Date(now + ms).toISOString();

  test('shows the two largest units down to minutes', () => {
    expect(timeLeft(inMs((2 * 24 + 4) * 3_600_000 + 30 * 60_000), now)).toBe('2d 4h');
    expect(timeLeft(inMs(3 * 3_600_000 + 12 * 60_000 + 59_000), now)).toBe('3h 12m');
    expect(timeLeft(inMs(8 * 60_000 + 30_000), now)).toBe('8m');
  });

  test('says when under a minute remains or the deadline has passed', () => {
    expect(timeLeft(inMs(30_000), now)).toBe('<1m');
    expect(timeLeft(inMs(0), now)).toBe('Due now');
    expect(timeLeft(inMs(-60_000), now)).toBe('Due now');
  });
});
