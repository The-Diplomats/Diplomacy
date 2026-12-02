import { http, HttpResponse } from 'msw';
import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from './App';
import { afterNextPaint } from './lib/after-paint';
import { signedIn, worker } from './test/msw';

test('moves between pages without a page loader, keeping the map backdrop', async () => {
  worker.use(
    signedIn(),
    http.get('/api/games', () => HttpResponse.json({ games: [], nextCursor: null })),
  );
  const runnerUrl = window.location.href;
  window.history.replaceState(null, '', '/rules');
  onTestFinished(() => window.history.replaceState(null, '', runnerUrl));
  await render(<App />);
  await expect.element(page.getByRole('link', { name: 'Back to Lobby' })).toBeVisible();
  await expect.poll(() => document.querySelector('.fixed.inset-0.z-0 svg')).toBeTruthy();
  // The app starts preloading pages after its first paint; wait until the lobby's is in.
  await new Promise<void>((resolve) => afterNextPaint(resolve));
  await import('./features/lobby/LobbyPage.tsx');
  await new Promise((resolve) => setTimeout(resolve, 0));

  const backdrop = document.querySelector('.fixed.inset-0.z-0 svg');
  const loaders: string[] = [];
  const observer = new MutationObserver(() => {
    for (const status of document.querySelectorAll('[role="status"]')) {
      loaders.push(status.getAttribute('aria-label') ?? '');
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  onTestFinished(() => observer.disconnect());

  await page.getByRole('link', { name: 'Back to Lobby' }).click();
  await expect.element(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  expect(loaders).not.toContain('Loading the page');
  expect(document.querySelector('.fixed.inset-0.z-0 svg')).toBe(backdrop);
});
