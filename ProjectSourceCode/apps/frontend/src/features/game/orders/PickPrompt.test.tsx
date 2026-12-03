import type { OrderInput } from '@diplomacy/contracts';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { PickPrompt } from './PickPrompt';

const board = makePhase().boardState;
const pick = { unit: 'mar', action: 'support', supported: 'par' } as const;

describe('PickPrompt', () => {
  test('offers supporting the unit holding only when that support is legal', async () => {
    const holdOnly: OrderInput[] = [{ action: 'support', unit: 'mar', supported: 'par' }];
    const moveOnly: OrderInput[] = [
      { action: 'support', unit: 'mar', supported: 'par', to: 'bur' },
    ];
    const renderWith = (legal: OrderInput[]) =>
      render(
        <PickPrompt
          pick={pick}
          choices={null}
          board={board}
          legal={legal}
          onOrder={() => {}}
          onCancel={() => {}}
        />,
      );

    const holding = await renderWith(holdOnly);
    await expect
      .element(holding.getByText('Click the unit in Paris again to support it holding.'))
      .toBeVisible();
    await holding.unmount();

    const moving = await renderWith(moveOnly);
    await expect.element(moving.getByText('Click where the unit in Paris moves.')).toBeVisible();
    await moving.unmount();

    const both = await renderWith([...holdOnly, ...moveOnly]);
    await expect
      .element(
        both.getByText(
          'Click where the unit in Paris moves, or that unit again to support it holding.',
        ),
      )
      .toBeVisible();
  });
});
