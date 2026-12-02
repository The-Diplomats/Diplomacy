import { describe, expect, test } from 'vitest';

import { makePhase } from '../../test/msw';
import { locationName, provinceFacts } from './names';

describe('locationName', () => {
  test('names a province, and a coast after its province', () => {
    expect(locationName('lvp')).toBe('Liverpool');
    expect(locationName('bul/ec')).toBe('Bulgaria (East Coast)');
    expect(locationName('stp/sc')).toBe('St. Petersburg (South Coast)');
  });

  test('falls back to the code for anything off the map', () => {
    expect(locationName('xyz')).toBe('XYZ');
  });
});

describe('provinceFacts', () => {
  const { boardState } = makePhase();

  test('gives an owner only to supply centres', () => {
    expect(provinceFacts('stp', boardState)).toMatchObject({
      name: 'St. Petersburg',
      kind: 'Coastal',
      supplyCenter: true,
      owner: 'russia',
    });
    expect(provinceFacts('bur', boardState)).toMatchObject({ supplyCenter: false, owner: null });
    expect(provinceFacts('bel', boardState)).toMatchObject({ supplyCenter: true, owner: null });
  });

  test('knows the map without a board', () => {
    expect(provinceFacts('nth')).toMatchObject({ name: 'North Sea', kind: 'Sea', owner: null });
  });
});
