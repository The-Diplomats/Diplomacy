import type { PhaseSummary } from '@diplomacy/contracts';

import { phaseParts } from '../../../lib/phase-format';

export type Clock = Pick<PhaseSummary, 'year' | 'season' | 'phaseType'>;

export type SeasonName = 'Spring' | 'Fall' | 'Winter';

export const SEASON_BG: Record<SeasonName, string> = {
  Spring: 'bg-gradient-to-b from-emerald-500/25 to-emerald-800/10',
  Fall: 'bg-gradient-to-b from-amber-500/25 to-orange-800/10',
  Winter: 'bg-gradient-to-b from-slate-400/25 to-slate-700/10',
};

/** Builds read as winter, as on the board. */
export function seasonName(clock: Clock): SeasonName {
  return phaseParts(clock).when.split(' ')[0] as SeasonName;
}
