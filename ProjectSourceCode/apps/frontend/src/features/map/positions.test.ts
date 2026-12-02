import { describe, expect, test } from 'vitest';

import savedPositions from './piece-positions.json';
import { defaultPiecePositions, piecePositions, starPosition } from './positions';
import { SC_POSITION_OVERRIDES } from './powers';
import type { MapData } from './types';

const data: MapData = await fetch('/maps/classical.json').then((response) => response.json());

describe('defaultPiecePositions', () => {
  const defaults = defaultPiecePositions(data);

  test('stands a supply centre unit below its star, clear of the flag', () => {
    for (const supplyCenter of data.supplyCenters) {
      const star = starPosition(supplyCenter);
      expect(defaults[supplyCenter.id]?.unit).toEqual({ x: star.x, y: star.y + 24 });
    }
  });

  test("uses godip's spot for every other location, coasts included", () => {
    const supplyCenterIds = new Set(data.supplyCenters.map((supplyCenter) => supplyCenter.id));
    const others = data.unitCenters.filter((center) => !supplyCenterIds.has(center.id));
    expect(others.some((center) => center.id.includes('/'))).toBe(true);
    for (const center of others) {
      expect(defaults[center.id]?.unit).toEqual({ x: center.x, y: center.y });
    }
  });

  test('puts the dislodged spot up and to the right of the unit', () => {
    for (const { unit, dislodged } of Object.values(defaults)) {
      expect(dislodged).toEqual({ x: unit.x + 18, y: unit.y - 18 });
    }
  });
});

describe('piecePositions', () => {
  test('takes saved spots and angles over the defaults', () => {
    const positions = piecePositions(data);
    for (const [id, saved] of Object.entries(savedPositions)) {
      expect(positions[id]).toEqual(saved);
    }
  });

  test('has a spot for every location a unit can stand', () => {
    const positions = piecePositions(data);
    for (const id of [...data.unitCenters, ...data.supplyCenters].map((location) => location.id)) {
      expect(positions[id]).toBeDefined();
    }
  });
});

describe('starPosition', () => {
  test("prefers the hand-placed star over godip's", () => {
    const [id, override] = Object.entries(SC_POSITION_OVERRIDES)[0]!;
    const supplyCenter = data.supplyCenters.find((center) => center.id === id)!;
    expect(starPosition(supplyCenter)).toEqual(override);
  });
});
