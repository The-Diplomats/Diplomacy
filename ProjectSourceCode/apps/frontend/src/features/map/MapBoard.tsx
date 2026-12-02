import { useMemo } from 'react';

import { Graticule } from './layers/Graticule.tsx';
import { HoverExtensionHighlight, HoverProvinceHighlight } from './layers/HoverOverlay.tsx';
import {
  CountryLabelHalos,
  CountryLabels,
  GodipLabels,
  SwitzerlandLabel,
} from './layers/LabelLayer.tsx';
import { DiplomacyLogo, MapExtensions, PaperNoiseOverlay } from './layers/MapChrome.tsx';
import { MapDefs } from './layers/MapDefs.tsx';
import { MapFrame } from './layers/MapFrame.tsx';
import { ProvinceLayer, SupplyCenterStars } from './layers/ProvinceLayer.tsx';
import { Vignette } from './layers/Vignette.tsx';

type Props = {
  hoveredId: string | null;
  onHoverEnter: (id: string) => void;
  onHoverLeave: (id: string) => void;
  onClickProvince?: (id: string) => void;
};

// Shared SVG composition for the Deluxe-styled Diplomacy board. Rendered by MapBackdrop (fullscreen
// non-game backdrop) and MapCanvas (interactive in-game view). Both wrappers provide their own
// outer container, zoom/pan, pointer-events setup, and MapProvider.
// Only the hover highlights follow the pointer; the rest re-renders only when the map's data,
// toggles or callbacks change, not on every hover, zoom or tilt.
export function MapBoard({ hoveredId, onHoverEnter, onHoverLeave, onClickProvince }: Props) {
  const base = useMemo(
    () => (
      <>
        <MapDefs />
        <MapFrame />
      </>
    ),
    [],
  );
  const provinces = useMemo(
    () => (
      <ProvinceLayer
        onHoverEnter={onHoverEnter}
        onHoverLeave={onHoverLeave}
        onClickProvince={onClickProvince}
      />
    ),
    [onHoverEnter, onHoverLeave, onClickProvince],
  );
  const middle = useMemo(
    () => (
      <>
        <MapExtensions />
        <Graticule />
      </>
    ),
    [],
  );
  const top = useMemo(
    () => (
      <>
        <Vignette />
        <PaperNoiseOverlay />
        <DiplomacyLogo />
        <SupplyCenterStars />
        <CountryLabelHalos />
        <CountryLabels />
        <GodipLabels />
        <SwitzerlandLabel />
      </>
    ),
    [],
  );

  return (
    <>
      {base}
      <g clipPath="url(#godip-content-clip)">
        {provinces}
        <HoverProvinceHighlight hoveredId={hoveredId} />
      </g>
      {middle}
      <HoverExtensionHighlight hoveredId={hoveredId} />
      {top}
    </>
  );
}
