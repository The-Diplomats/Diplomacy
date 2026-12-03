import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import type { OrderEntry } from '../orders/use-orders';
import { GamePanel } from './GamePanel';

const board = makePhase().boardState;

const entry: OrderEntry = {
  orders: [{ action: 'move', unit: 'par', to: 'bur' }],
  legal: [
    { action: 'hold', unit: 'par' },
    { action: 'move', unit: 'par', to: 'bur' },
    { action: 'hold', unit: 'mar' },
    { action: 'hold', unit: 'bre' },
  ],
  rejected: new Map([['par', 'Burgundy is taken']]),
  loading: false,
  saving: false,
  loadError: null,
  retry: () => {},
  setOrder: () => {},
  clearOrder: () => {},
};

describe('GamePanel', () => {
  test('lists every unit to order by full name, with the order or the default', async () => {
    const view = await render(
      <GamePanel expanded onToggle={() => {}} entry={entry} board={board} />,
    );

    await expect.element(view.getByText('1/3')).toBeVisible();
    await expect.element(view.getByText('Army in Paris')).toBeVisible();
    await expect.element(view.getByText('moves to Burgundy')).toBeVisible();
    await expect.element(view.getByText('Not saved: Burgundy is taken')).toBeVisible();
    await expect.element(view.getByText('Army in Marseilles')).toBeVisible();
    await expect.element(view.getByText('No order (holds)').first()).toBeVisible();
  });

  test('says it is loading rather than that there is nothing to order', async () => {
    const view = await render(
      <GamePanel
        expanded
        onToggle={() => {}}
        entry={{ ...entry, orders: [], legal: [], loading: true }}
        board={board}
      />,
    );
    await expect.element(view.getByText('Loading orders…')).toBeVisible();
    await expect.element(view.getByText('Nothing to order this phase.')).not.toBeInTheDocument();
  });

  test('says when there is nothing to order', async () => {
    const view = await render(
      <GamePanel
        expanded
        onToggle={() => {}}
        entry={{ ...entry, orders: [], legal: [], rejected: new Map() }}
        board={board}
      />,
    );
    await expect.element(view.getByText('Nothing to order this phase.')).toBeVisible();
  });
});
