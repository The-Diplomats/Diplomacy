import type { BoardState } from '@diplomacy/contracts';
import { createContext, type ReactNode, useMemo } from 'react';

import type { LayerToggles } from './hooks/useLayerToggles.ts';
import { type Power, provinceTint } from './powers.ts';
import type { MapData } from './types.ts';

export type MapContextValue = {
  data: MapData;
  toggles: LayerToggles;
  tintOf: (provinceId: string) => Power;
};

// eslint-disable-next-line react-refresh/only-export-components -- context + Provider ship together
export const MapContext = createContext<MapContextValue | null>(null);

export function MapProvider({
  data,
  toggles,
  board,
  children,
}: {
  data: MapData;
  toggles: LayerToggles;
  board?: BoardState;
  children: ReactNode;
}) {
  const value = useMemo(() => {
    const supplyCenterIds = new Set(data.supplyCenters.map((supplyCenter) => supplyCenter.id));
    const tintOf = (provinceId: string) => provinceTint(provinceId, supplyCenterIds, board);
    return { data, toggles, tintOf };
  }, [board, data, toggles]);
  return <MapContext.Provider value={value}>{children}</MapContext.Provider>;
}
