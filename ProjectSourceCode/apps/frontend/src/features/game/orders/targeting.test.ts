import type { OrderInput } from '@diplomacy/contracts';
import { describe, expect, test } from 'vitest';

import { clickTarget, pickStep, pickTargets } from './targeting';

const legal: OrderInput[] = [
  { action: 'hold', unit: 'lvp' },
  { action: 'move', unit: 'lvp', to: 'yor' },
  { action: 'move', unit: 'lvp', to: 'edi' },
  { action: 'support', unit: 'lvp', supported: 'edi' },
  { action: 'support', unit: 'lvp', supported: 'edi', to: 'yor' },
  { action: 'move', unit: 'nth', to: 'stp/nc' },
  { action: 'move', unit: 'bre', to: 'spa/nc' },
  { action: 'move', unit: 'bre', to: 'spa/sc' },
  { action: 'convoy', unit: 'eng', army: 'lon', to: 'bre' },
  { action: 'convoy', unit: 'eng', army: 'lon', to: 'pic' },
];

describe('pickStep and pickTargets', () => {
  test('highlights where a unit can move, by province even for a coast', () => {
    expect(pickTargets(pickStep({ unit: 'lvp', action: 'move' }, legal))).toEqual(
      new Set(['yor', 'edi']),
    );
    expect(pickTargets(pickStep({ unit: 'nth', action: 'move' }, legal))).toEqual(new Set(['stp']));
  });

  test('highlights the units a support can back first, then where it backs them to', () => {
    expect(pickTargets(pickStep({ unit: 'lvp', action: 'support' }, legal))).toEqual(
      new Set(['edi']),
    );
    const second = pickStep({ unit: 'lvp', action: 'support', supported: 'edi' }, legal);
    expect(second.final).toBe(true);
    expect(pickTargets(second)).toEqual(new Set(['edi', 'yor']));
  });

  test('highlights the armies a convoy can carry first, then where to', () => {
    expect(pickTargets(pickStep({ unit: 'eng', action: 'convoy' }, legal))).toEqual(
      new Set(['lon']),
    );
    expect(pickTargets(pickStep({ unit: 'eng', action: 'convoy', army: 'lon' }, legal))).toEqual(
      new Set(['bre', 'pic']),
    );
  });
});

describe('clickTarget', () => {
  test('finishes a move on a highlighted province and ignores anywhere else', () => {
    expect(clickTarget({ unit: 'lvp', action: 'move' }, 'yor', legal)).toEqual({
      kind: 'done',
      order: { action: 'move', unit: 'lvp', to: 'yor' },
    });
    expect(clickTarget({ unit: 'lvp', action: 'move' }, 'par', legal)).toEqual({
      kind: 'ignored',
    });
  });

  test('takes a support in two clicks; the supported unit again means holding', () => {
    const first = clickTarget({ unit: 'lvp', action: 'support' }, 'edi', legal);
    expect(first).toEqual({
      kind: 'next',
      pick: { unit: 'lvp', action: 'support', supported: 'edi' },
    });
    const pick = { unit: 'lvp', action: 'support', supported: 'edi' } as const;
    expect(clickTarget(pick, 'edi', legal)).toEqual({
      kind: 'done',
      order: { action: 'support', unit: 'lvp', supported: 'edi' },
    });
    expect(clickTarget(pick, 'yor', legal)).toEqual({
      kind: 'done',
      order: { action: 'support', unit: 'lvp', supported: 'edi', to: 'yor' },
    });
  });

  test('takes a convoy in two clicks', () => {
    expect(clickTarget({ unit: 'eng', action: 'convoy' }, 'lon', legal)).toEqual({
      kind: 'next',
      pick: { unit: 'eng', action: 'convoy', army: 'lon' },
    });
    expect(clickTarget({ unit: 'eng', action: 'convoy', army: 'lon' }, 'pic', legal)).toEqual({
      kind: 'done',
      order: { action: 'convoy', unit: 'eng', army: 'lon', to: 'pic' },
    });
  });

  test('asks which coast when a province has two', () => {
    expect(clickTarget({ unit: 'bre', action: 'move' }, 'spa', legal)).toEqual({
      kind: 'choose',
      orders: [
        { action: 'move', unit: 'bre', to: 'spa/nc' },
        { action: 'move', unit: 'bre', to: 'spa/sc' },
      ],
    });
  });
});
