import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { PowersPanel } from './PowersPanel';

describe('PowersPanel', () => {
  test("marks the player's own power", async () => {
    const view = await render(
      <PowersPanel
        activePower={null}
        onSelect={() => {}}
        board={makePhase().boardState}
        viewerPower="england"
      />,
    );

    await expect
      .element(view.getByRole('button', { name: 'England, you, 3 supply centres' }))
      .toBeInTheDocument();
    await expect
      .element(view.getByRole('button', { name: 'France, 3 supply centres' }))
      .toBeInTheDocument();
  });
});
