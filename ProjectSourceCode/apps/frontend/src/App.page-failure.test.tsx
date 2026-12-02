import { http, HttpResponse } from 'msw';
import { expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';

import { App } from './App';
import { signedIn, worker } from './test/msw';

// Its own file: pages another test already loaded stay in this page's module cache.
test('offers a retry when a page fails to load', async () => {
  worker.use(
    signedIn(),
    http.get('/src/features/rules/GameRules.tsx', () => new HttpResponse(null, { status: 500 })),
  );
  const runnerUrl = window.location.href;
  window.history.replaceState(null, '', '/rules');
  onTestFinished(() => window.history.replaceState(null, '', runnerUrl));
  await render(<App />);

  await expect.element(page.getByText("Couldn't load the page")).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect.poll(() => document.querySelector('.fixed.inset-0.z-0 svg')).toBeTruthy();
});
