import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { makePhase } from '../../../test/msw';
import { ReadyBar } from './ReadyBar';

const status = { ...makePhase().readiness, readyCount: 2, affectedCount: 4 };

// Minutes out, so a slow run still reads the same minute.
const grace = {
  ...status,
  ready: true,
  readyCount: 4,
  graceActive: true,
  skipGraceVotes: 1,
  graceEndsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
};

const idle = { saving: false, votedSkip: false, pending: false, onSkip: () => {} };

describe('ReadyBar', () => {
  test('marks the player ready, and waits while orders are still saving', async () => {
    const onToggle = vi.fn();
    const view = await render(<ReadyBar status={status} {...idle} onToggle={onToggle} />);

    const toggle = view.getByRole('button', { name: 'Ready 2/4' });
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    expect(onToggle).toHaveBeenCalledWith(true);

    onToggle.mockClear();
    await view.rerender(<ReadyBar status={status} {...idle} saving onToggle={onToggle} />);
    await expect.element(toggle).toHaveAttribute('aria-disabled', 'true');
    // Forced: Playwright waits for an aria-disabled button to become enabled before clicking it.
    await toggle.click({ force: true });
    expect(onToggle).not.toHaveBeenCalled();
  });

  test('says so when the player has nothing to order', async () => {
    const view = await render(
      <ReadyBar status={{ ...status, affected: false }} {...idle} onToggle={() => {}} />,
    );
    await expect.element(view.getByText('Nothing to order this phase')).toBeVisible();
    await expect.element(view.getByRole('button')).not.toBeInTheDocument();
  });

  test('counts down once everyone is ready, takes the ready back, and votes once to skip', async () => {
    const onToggle = vi.fn();
    const onSkip = vi.fn();
    const view = await render(
      <ReadyBar status={grace} {...idle} onToggle={onToggle} onSkip={onSkip} />,
    );

    await expect.element(view.getByText(/^[45]:\d\d$/)).toBeVisible();
    await view.getByRole('button', { name: 'Ready 4/4' }).click();
    expect(onToggle).toHaveBeenCalledWith(false);
    await view.getByRole('button', { name: 'Skip wait 1/4' }).click();
    expect(onSkip).toHaveBeenCalled();

    await view.rerender(
      <ReadyBar status={grace} {...idle} votedSkip onToggle={onToggle} onSkip={onSkip} />,
    );
    await expect
      .element(view.getByRole('button', { name: 'Voted to skip 1/4' }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  test('says it is resolving once the time is up, with nothing left to skip', async () => {
    const view = await render(
      <ReadyBar
        status={{ ...grace, graceEndsAt: new Date(Date.now() - 1000).toISOString() }}
        {...idle}
        onToggle={() => {}}
      />,
    );
    await expect.element(view.getByText('Resolving…')).toBeVisible();
    await expect.element(view.getByRole('button', { name: /Skip/ })).not.toBeInTheDocument();
  });
});
