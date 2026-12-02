import { describe, expect, test } from 'vitest';

import { provinceTint } from './powers';

describe('provinceTint', () => {
  const supplyCenterIds = new Set(['par', 'bel', 'mun']);
  const board = { supplyCenters: { par: 'germany', mun: 'germany' } as const };

  test("paints a supply centre in its owner's colour", () => {
    expect(provinceTint('par', supplyCenterIds, board)).toBe('germany');
  });

  test('leaves an unowned supply centre neutral, even one that was a home centre', () => {
    expect(provinceTint('bel', supplyCenterIds, board)).toBe('neutral');
    expect(provinceTint('mun', supplyCenterIds, { supplyCenters: {} })).toBe('neutral');
  });

  test('keeps the home colour for land without a centre, and for every province before a game', () => {
    expect(provinceTint('bur', supplyCenterIds, board)).toBe('france');
    expect(provinceTint('par', supplyCenterIds)).toBe('france');
    expect(provinceTint('nth', supplyCenterIds, board)).toBe('water');
  });
});
