import { expect, test } from '@playwright/test';

import { apiUrl, credentials } from './env';

test(
  'creates a private game, finds it under my games, then cancels it',
  { tag: '@smoke' },
  async ({ page }) => {
    const { identifier, password } = credentials();
    const name = `E2E lobby ${Date.now()}`;

    await page.goto('/auth/login');
    await page.getByLabel('Email or username').fill(identifier);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();

    await page.getByRole('button', { name: 'New game' }).first().click();
    await page.getByLabel('Name').fill(name);
    await page.getByRole('checkbox').click();
    // The id comes from the create response, so cleanup can't be skipped by a later failure.
    const createResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/games'),
    );
    await page.getByRole('button', { name: 'Create game' }).click();
    const created = await createResponse;
    expect(created.status()).toBe(201);
    const gameId = ((await created.json()) as { id: string }).id;

    try {
      await expect(page).toHaveURL(new RegExp(`/game/${gameId}$`));
      await page.goto('/lobby');
      await expect(page.getByText(name)).toBeVisible();
    } finally {
      // Smoke runs against prod too. A soft check reports a failed cleanup without hiding an
      // earlier failure.
      const cancelled = await page.request.delete(`${apiUrl}/games/${gameId}`);
      expect.soft(cancelled.status()).toBe(204);
    }

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
  },
);
