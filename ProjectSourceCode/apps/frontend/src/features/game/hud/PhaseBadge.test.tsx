import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { PhaseBadge } from './PhaseBadge';

describe('PhaseBadge', () => {
  test('shows the season, the phase and the time left', async () => {
    const { boardState } = makePhase();
    const deadlineAt = new Date(Date.now() + (2 * 60 + 30) * 60_000 + 30_000).toISOString();
    const view = await render(<PhaseBadge board={boardState} deadlineAt={deadlineAt} />);

    await expect.element(view.getByText('Spring 1901')).toBeVisible();
    await expect.element(view.getByText('Movement')).toBeVisible();
    await expect.element(view.getByText('2h 30m')).toBeVisible();
  });

  test('calls a build phase winter, though it is stored as fall', async () => {
    const board = {
      ...makePhase().boardState,
      season: 'fall' as const,
      phaseType: 'build' as const,
    };
    const view = await render(<PhaseBadge board={board} />);

    await expect.element(view.getByText('Winter 1901')).toBeVisible();
    await expect.element(view.getByText('Builds')).toBeVisible();
  });
});
