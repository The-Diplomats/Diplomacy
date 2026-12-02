import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

import { apiUrl, hostCredentials, signIn } from './env';

test('joins a private game from an invite link, waits with the host, then leaves', async ({
  page,
  playwright,
}) => {
  await withHostedGame(await playwright.request.newContext(), true, async (game) => {
    await signIn(page);
    // Lower case and spaced out, as a code pasted from a chat might be.
    await page.goto(
      `/join/${game.inviteCode?.slice(0, 4).toLowerCase()}%20${game.inviteCode?.slice(4)}`,
    );
    await expect(page).toHaveURL(new RegExp(`/game/${game.id}$`));
    await expectSeatedWithHost(page);
    await expect(page.getByText(game.inviteCode ?? '')).toBeVisible();

    await page.getByRole('button', { name: 'Leave' }).click();
    await page.getByRole('button', { name: 'Leave game' }).click();
    await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
  });
});

test('joins a public game straight from its link', async ({ page, playwright }) => {
  await withHostedGame(await playwright.request.newContext(), false, async (game) => {
    await signIn(page);
    await page.goto(`/game/${game.id}/join`);

    await expect(page).toHaveURL(new RegExp(`/game/${game.id}$`));
    await expectSeatedWithHost(page);
  });
});

type HostedGame = { id: string; inviteCode?: string };

/** The scenario's second player hosts a game for the test, and cancels it afterwards. */
async function withHostedGame(
  host: APIRequestContext,
  isPrivate: boolean,
  run: (game: HostedGame) => Promise<void>,
) {
  const signedIn = await host.post(`${apiUrl}/auth/login`, { data: hostCredentials() });
  expect(signedIn.status()).toBe(200);
  const created = await host.post(`${apiUrl}/games`, {
    data: { name: `E2E link ${Date.now()}`, private: isPrivate },
  });
  expect(created.status()).toBe(201);
  const game = (await created.json()) as HostedGame;

  try {
    await run(game);
  } finally {
    const cancelled = await host.delete(`${apiUrl}/games/${game.id}`);
    expect.soft(cancelled.status()).toBe(204);
    await host.dispose();
  }
}

async function expectSeatedWithHost(page: Page) {
  const roster = page.getByRole('list', { name: 'Players' });
  await expect(roster).toContainText('e2e_host');
  await expect(roster).toContainText('e2e_user');
  await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
}
