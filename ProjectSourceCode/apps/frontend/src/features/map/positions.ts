import savedPositions from './piece-positions.json';
import { SC_POSITION_OVERRIDES } from './powers.ts';
import type { MapData, SupplyCenterData } from './types.ts';

export type Point = { x: number; y: number };
/** `angle` turns the piece clockwise from facing west, in degrees. */
export type Spot = Point & { angle?: number };
export type PiecePlacement = { unit: Spot; dislodged: Spot };
export type PiecePositions = Record<string, PiecePlacement>;

const UNIT_BELOW_STAR = 24;
const DISLODGED_OFFSET: Point = { x: 18, y: -18 };

export function starPosition(supplyCenter: SupplyCenterData): Point {
  return SC_POSITION_OVERRIDES[supplyCenter.id] ?? { x: supplyCenter.x, y: supplyCenter.y };
}

/** Where each location's unit stands, and where it lies once dislodged. */
export function piecePositions(data: MapData): PiecePositions {
  return { ...defaultPiecePositions(data), ...(savedPositions as PiecePositions) };
}

// godip's own spot for provinces without a supply centre; beside the star for those with one, so
// the unit doesn't cover the owner's flag.
export function defaultPiecePositions(data: MapData): PiecePositions {
  const positions: PiecePositions = {};
  for (const center of data.unitCenters) {
    positions[center.id] = placement({ x: center.x, y: center.y });
  }
  for (const supplyCenter of data.supplyCenters) {
    const star = starPosition(supplyCenter);
    positions[supplyCenter.id] = placement({ x: star.x, y: star.y + UNIT_BELOW_STAR });
  }
  return positions;
}

function placement(unit: Point): PiecePlacement {
  return { unit, dislodged: { x: unit.x + DISLODGED_OFFSET.x, y: unit.y + DISLODGED_OFFSET.y } };
}
