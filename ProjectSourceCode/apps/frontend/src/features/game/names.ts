import type { BoardState, Power } from '@diplomacy/contracts';
import { CLASSIC_PROVINCES, type ProvinceCode, type ProvinceMeta } from '@diplomacy/game-types';

export const POWER_NAMES: Record<Power, string> = {
  austria: 'Austria-Hungary',
  england: 'England',
  france: 'France',
  germany: 'Germany',
  italy: 'Italy',
  russia: 'Russia',
  turkey: 'Turkey',
};

const COAST_NAMES: Record<string, string> = {
  ec: 'East Coast',
  nc: 'North Coast',
  sc: 'South Coast',
};

const PROVINCE_KINDS = { land: 'Inland', coast: 'Coastal', sea: 'Sea' } as const;

/** The province a map location is in: `stp/nc` is St. Petersburg. */
export function provinceOf(location: string): ProvinceMeta | undefined {
  return CLASSIC_PROVINCES[location.split('/')[0] as ProvinceCode];
}

/** "Liverpool", or "Bulgaria (East Coast)" for a coast; the code itself for anything unknown. */
export function locationName(location: string): string {
  const province = provinceOf(location);
  if (!province) {
    return location.toUpperCase();
  }
  const coast = location.split('/')[1];
  return coast ? `${province.name} (${COAST_NAMES[coast] ?? coast.toUpperCase()})` : province.name;
}

export type ProvinceFacts = {
  name: string;
  kind: (typeof PROVINCE_KINDS)[keyof typeof PROVINCE_KINDS];
  supplyCenter: boolean;
  owner: Power | null;
};

/** What a player needs to know about a province, from the map and, once a game is on, its board. */
export function provinceFacts(provinceId: string, board?: BoardState): ProvinceFacts | null {
  const province = provinceOf(provinceId);
  if (!province) {
    return null;
  }
  return {
    name: province.name,
    kind: PROVINCE_KINDS[province.type],
    supplyCenter: province.supplyCenter,
    owner: province.supplyCenter ? (board?.supplyCenters[provinceId] ?? null) : null,
  };
}
