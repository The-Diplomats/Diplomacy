import type { OrderInput } from '@diplomacy/contracts';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { OrderActions } from './OrderActions';
import type { OrderEntry } from './use-orders';

const board = makePhase().boardState;

const legal: OrderInput[] = [
  { action: 'hold', unit: 'par' },
  { action: 'move', unit: 'par', to: 'bur' },
  { action: 'support', unit: 'par', supported: 'mar' },
];

function makeEntry(overrides: Partial<OrderEntry> = {}): OrderEntry {
  return {
    orders: [],
    legal,
    rejected: new Map(),
    loading: false,
    saving: false,
    loadError: null,
    retry: vi.fn(),
    setOrder: vi.fn(),
    clearOrder: vi.fn(),
    ...overrides,
  };
}

describe('OrderActions', () => {
  test('offers only the legal orders, holding directly and picking a target for the rest', async () => {
    const onPick = vi.fn();
    const onOrder = vi.fn();
    const view = await render(
      <OrderActions
        provinceId="par"
        board={board}
        entry={makeEntry()}
        onPick={onPick}
        onOrder={onOrder}
      />,
    );

    await expect.element(view.getByRole('button', { name: 'Convoy' })).not.toBeInTheDocument();
    await view.getByRole('button', { name: 'Hold' }).click();
    expect(onOrder).toHaveBeenCalledWith({ action: 'hold', unit: 'par' });
    await view.getByRole('button', { name: 'Support' }).click();
    expect(onPick).toHaveBeenCalledWith({ unit: 'par', action: 'support' });
  });

  test('shows the order given, why it was refused, and clears it', async () => {
    const entry = makeEntry({
      orders: [{ action: 'move', unit: 'par', to: 'bur' }],
      rejected: new Map([['par', 'Burgundy is not adjacent']]),
    });
    const view = await render(
      <OrderActions
        provinceId="par"
        board={board}
        entry={entry}
        onPick={() => {}}
        onOrder={() => {}}
      />,
    );

    await expect.element(view.getByText('Ordered: moves to Burgundy')).toBeVisible();
    await expect.element(view.getByText('Not saved: Burgundy is not adjacent')).toBeVisible();
    await view.getByRole('button', { name: 'Clear' }).click();
    expect(entry.clearOrder).toHaveBeenCalledWith('par');
  });

  test('offers a build on an empty home centre, naming the coast for a fleet', async () => {
    const entry = makeEntry({
      legal: [
        { action: 'build', unit: 'stp', unitType: 'army' },
        { action: 'build', unit: 'stp/nc', unitType: 'fleet' },
      ],
    });
    const view = await render(
      <OrderActions
        provinceId="stp"
        board={board}
        entry={entry}
        onPick={() => {}}
        onOrder={() => {}}
      />,
    );

    await expect.element(view.getByRole('button', { name: 'Build army' })).toBeVisible();
    await expect
      .element(view.getByRole('button', { name: 'Build fleet North Coast' }))
      .toBeVisible();
  });

  test('shows nothing for a province the player has no orders in', async () => {
    const view = await render(
      <OrderActions
        provinceId="lvp"
        board={board}
        entry={makeEntry()}
        onPick={() => {}}
        onOrder={() => {}}
      />,
    );
    expect(view.container.textContent).toBe('');
  });
});
