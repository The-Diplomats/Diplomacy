import type { BoardState } from '@diplomacy/contracts';
import { CLASSIC_PROVINCES, STARTING_UNITS } from '@diplomacy/game-types';

/** Spring 1901 as a game starts: every power on its home centres. */
export function openingBoard(): BoardState {
  const supplyCenters: BoardState['supplyCenters'] = {};
  for (const [id, province] of Object.entries(CLASSIC_PROVINCES)) {
    if (province.homeOf) {
      supplyCenters[id] = province.homeOf;
    }
  }
  return {
    year: 1901,
    season: 'spring',
    phaseType: 'movement',
    units: STARTING_UNITS.map((unit) => ({ ...unit })),
    supplyCenters,
    dislodged: [],
    standoffs: [],
  };
}
