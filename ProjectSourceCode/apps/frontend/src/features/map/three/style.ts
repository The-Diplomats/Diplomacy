import type { Power } from '@diplomacy/contracts';

type Finish = { color: string; metalness: number; roughness: number };

const ENAMEL = { metalness: 0.32, roughness: 0.43 };
const METAL = { metalness: 0.75, roughness: 0.34 };

export const PIECE_FINISH: Record<Power, Finish> = {
  england: { color: '#2d4f9c', ...ENAMEL },
  france: { color: '#6293c8', ...ENAMEL },
  germany: { color: '#4b4f57', ...ENAMEL },
  austria: { color: '#c4532f', ...ENAMEL },
  italy: { color: '#3f8a50', ...ENAMEL },
  russia: { color: '#b8bcc2', ...METAL },
  turkey: { color: '#c9a13e', ...METAL },
};

export const ENV_MAP_INTENSITY = 0.3;

// Fleet length in map units; the army keeps its size relative to the fleet.
export const PIECE_SCALE = 51 / 50.8;

export const CHIP = { radius: 15, height: 2.7, side: '#3b2d22' };

export const LIGHTS = {
  key: { color: '#ffd9a8', intensity: 3.8, elevationDeg: 40 },
  rim: { color: '#b8c8f0', intensity: 1.3, elevationDeg: 60 },
  fill: 0.3,
  // The title's corner of the map, in map coordinates; the key light shines from there.
  keyFrom: { x: -170, y: 140 },
  shadowOpacity: 0.6,
};
