import { useMap } from '../hooks/useMap.ts';

/** Outlines the provinces the player can click to finish an order. */
export function TargetHighlights({ provinces }: { provinces: ReadonlySet<string> }) {
  const { data } = useMap();
  return (
    <g pointerEvents="none">
      {data.provinces
        .filter((province) => provinces.has(province.id))
        .map((province) => (
          <path
            key={province.id}
            d={province.d}
            fill="rgb(250 204 21 / 0.28)"
            stroke="#facc15"
            strokeWidth={3}
            strokeLinejoin="round"
          />
        ))}
    </g>
  );
}
