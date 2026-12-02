import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase, makePlayer } from '../../../test/msw';
import { PowerDetailPanel } from './PowerDetailPanel';

describe('PowerDetailPanel', () => {
  test('says who plays the power, and lists its centres and units by name', async () => {
    const view = await render(
      <PowerDetailPanel
        power="russia"
        player={makePlayer({ username: 'kofi', power: 'russia' })}
        isViewer
        board={makePhase().boardState}
        onClose={() => {}}
      />,
    );

    await expect.element(view.getByText('Played by kofi (you)')).toBeVisible();
    await expect.element(view.getByText('Supply centres (4)')).toBeVisible();
    await expect
      .element(view.getByText('Moscow, Sevastopol, St. Petersburg, Warsaw'))
      .toBeVisible();
    await expect.element(view.getByText('Fleet in St. Petersburg (South Coast)')).toBeVisible();
  });

  test('lists a dislodged unit, which still has a retreat to order', async () => {
    const board = {
      ...makePhase().boardState,
      phaseType: 'retreat' as const,
      units: [],
      dislodged: [
        {
          unit: { type: 'army' as const, owner: 'italy' as const, location: 'ven' as const },
          attackerFrom: 'tyr' as const,
        },
      ],
    };
    const view = await render(
      <PowerDetailPanel power="italy" isViewer={false} board={board} onClose={() => {}} />,
    );

    await expect.element(view.getByText('Army in Venice (dislodged)')).toBeVisible();
    await expect.element(view.getByText('No player', { exact: false })).toBeVisible();
  });
});
