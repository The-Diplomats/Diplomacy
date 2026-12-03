import type { BoardState } from '@diplomacy/contracts';
import { describe, expect, test } from 'vitest';

import { makePhase } from '../../../test/msw';
import { orderAction, unitLabel } from './wording';

const board = makePhase().boardState;

describe('unitLabel', () => {
  test('names the unit by type and full place name', () => {
    expect(unitLabel('par', board)).toBe('Army in Paris');
    expect(unitLabel('stp/sc', board)).toBe('Fleet in St. Petersburg (South Coast)');
  });

  test('in a retreat, names the dislodged unit rather than the attacker standing there', () => {
    const retreat: BoardState = {
      ...board,
      phaseType: 'retreat',
      units: [{ type: 'army', owner: 'germany', location: 'bel' }],
      dislodged: [
        { unit: { type: 'fleet', owner: 'france', location: 'bel' }, attackerFrom: 'ruh' },
      ],
    };
    expect(unitLabel('bel', retreat)).toBe('Fleet in Belgium');
    expect(unitLabel('bel', { ...retreat, phaseType: 'movement' })).toBe('Army in Belgium');
  });

  test('names just the place when no unit stands there', () => {
    expect(unitLabel('bur', board)).toBe('Burgundy');
  });
});

describe('orderAction', () => {
  test('words every order with full names', () => {
    expect(orderAction({ action: 'hold', unit: 'par' }, board)).toBe('holds');
    expect(orderAction({ action: 'move', unit: 'par', to: 'bur' }, board)).toBe(
      'moves to Burgundy',
    );
    expect(orderAction({ action: 'move', unit: 'lon', to: 'bel', viaConvoy: true }, board)).toBe(
      'moves to Belgium by convoy',
    );
    expect(orderAction({ action: 'support', unit: 'mar', supported: 'par' }, board)).toBe(
      'supports the army in Paris holding',
    );
    expect(
      orderAction({ action: 'support', unit: 'mar', supported: 'par', to: 'bur' }, board),
    ).toBe('supports the army in Paris to Burgundy');
    expect(orderAction({ action: 'convoy', unit: 'nth', army: 'lvp', to: 'nwy' }, board)).toBe(
      'convoys the army in Liverpool to Norway',
    );
    expect(orderAction({ action: 'disband', unit: 'par' }, board)).toBe('disbands');
    expect(orderAction({ action: 'build', unit: 'stp/nc', unitType: 'fleet' }, board)).toBe(
      'builds a fleet',
    );
  });

  test('finds a supported fleet standing on a coast', () => {
    expect(orderAction({ action: 'support', unit: 'mos', supported: 'stp' }, board)).toBe(
      'supports the fleet in St. Petersburg holding',
    );
  });
});
