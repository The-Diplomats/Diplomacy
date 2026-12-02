import { expect, test } from '@playwright/test';

import { apiUrl, hostCredentials, signIn } from './env';

test('joins a private game from an invite link and lands in it', async ({ page, playwright }) => {
  const host = await playwright.request.newContext();
  const signedIn = await host.post(`${apiUrl}/auth/login`, { data: hostCredentials() });
  expect(signedIn.status()).toBe(200);
  const created = await host.post(`${apiUrl}/games`, {
    data: { name: `E2E invite ${Date.now()}`, private: true },
  });
  expect(created.status()).toBe(201);
  const game = (await created.json()) as { id: string; inviteCode: string };

  try {
    await signIn(page);
    // Lower case and spaced out, as a code pasted from a chat might be.
    await page.goto(
      `/join/${game.inviteCode.slice(0, 4).toLowerCase()}%20${game.inviteCode.slice(4)}`,
    );
    await expect(page).toHaveURL(new RegExp(`/game/${game.id}$`));

    const detail = await page.request.get(`${apiUrl}/games/${game.id}`);
    expect(detail.status()).toBe(200);
    const { players } = (await detail.json()) as { players: { username: string | null }[] };
    expect(players.map((player) => player.username)).toContain('e2e_user');
  } finally {
    const cancelled = await host.delete(`${apiUrl}/games/${game.id}`);
    expect.soft(cancelled.status()).toBe(204);
    await host.dispose();
  }
});
