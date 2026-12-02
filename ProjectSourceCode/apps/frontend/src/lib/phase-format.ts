import type { PhaseSummary } from '@diplomacy/contracts';

import { DAY, HOUR, MINUTE } from './time';

type PhaseClock = Pick<PhaseSummary, 'year' | 'season' | 'phaseType'>;

const SEASON_NAMES: Record<PhaseClock['season'], string> = {
  spring: 'Spring',
  fall: 'Fall',
};

const PHASE_NAMES: Record<PhaseClock['phaseType'], string> = {
  movement: 'Movement',
  retreat: 'Retreats',
  build: 'Builds',
};

export function phaseLabel(clock: PhaseClock): string {
  const { when, phase } = phaseParts(clock);
  return `${when} · ${phase}`;
}

// Builds are stored as fall but read as winter, as on the board.
export function phaseParts({ year, season, phaseType }: PhaseClock) {
  const seasonName = phaseType === 'build' ? 'Winter' : SEASON_NAMES[season];
  return { when: `${seasonName} ${year}`, phase: PHASE_NAMES[phaseType] };
}

export function timeLeft(deadlineAt: string, now: number): string {
  const remaining = Date.parse(deadlineAt) - now;
  if (remaining <= 0) {
    return 'Due now';
  }
  if (remaining < MINUTE) {
    return '<1m';
  }
  const days = Math.floor(remaining / DAY);
  const hours = Math.floor((remaining % DAY) / HOUR);
  const minutes = Math.floor((remaining % HOUR) / MINUTE);
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}
