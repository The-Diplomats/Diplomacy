import type { BoardState, Power, Unit } from '@diplomacy/contracts';

// Spring 1901, until the board page loads the game's real phase.
const UNITS: Unit[] = [
  { owner: 'austria', type: 'army', location: 'vie' },
  { owner: 'austria', type: 'army', location: 'bud' },
  { owner: 'austria', type: 'fleet', location: 'tri' },
  { owner: 'england', type: 'fleet', location: 'lon' },
  { owner: 'england', type: 'fleet', location: 'edi' },
  { owner: 'england', type: 'army', location: 'lvp' },
  { owner: 'france', type: 'fleet', location: 'bre' },
  { owner: 'france', type: 'army', location: 'par' },
  { owner: 'france', type: 'army', location: 'mar' },
  { owner: 'germany', type: 'fleet', location: 'kie' },
  { owner: 'germany', type: 'army', location: 'ber' },
  { owner: 'germany', type: 'army', location: 'mun' },
  { owner: 'italy', type: 'fleet', location: 'nap' },
  { owner: 'italy', type: 'army', location: 'rom' },
  { owner: 'italy', type: 'army', location: 'ven' },
  { owner: 'russia', type: 'fleet', location: 'stp/sc' },
  { owner: 'russia', type: 'army', location: 'mos' },
  { owner: 'russia', type: 'army', location: 'war' },
  { owner: 'russia', type: 'fleet', location: 'sev' },
  { owner: 'turkey', type: 'fleet', location: 'ank' },
  { owner: 'turkey', type: 'army', location: 'con' },
  { owner: 'turkey', type: 'army', location: 'smy' },
];

export const MOCK_BOARD: BoardState = {
  year: 1901,
  season: 'spring',
  phaseType: 'movement',
  units: UNITS,
  supplyCenters: Object.fromEntries(
    UNITS.map((unit): [string, Power] => [unit.location.split('/')[0] ?? '', unit.owner]),
  ),
  dislodged: [],
  standoffs: [],
};
