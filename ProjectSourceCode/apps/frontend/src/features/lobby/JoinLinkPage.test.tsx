import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { makeGame, problemResponse, worker } from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { JoinLinkPage } from './JoinLinkPage';

describe('JoinLinkPage', () => {
  test('joins once with the code from the link and goes into the game', async () => {
    const game = makeGame({ private: true });
    const sent: unknown[] = [];
    worker.use(
      http.post('/api/games/join', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ game, players: [] });
      }),
    );
    await renderWithProviders(<JoinLinkPage />, { route: '/join/TREATY22', path: '/join/:code' });

    await expect.element(page.getByText(`Game page ${game.id}`)).toBeVisible();
    expect(sent).toEqual([{ inviteCode: 'TREATY22' }]);
  });

  test('explains a dead link and offers the way back to the lobby', async () => {
    worker.use(
      http.post('/api/games/join', () => problemResponse(404, 'No game has that invite code.')),
    );
    await renderWithProviders(<JoinLinkPage />, { route: '/join/NOSUCHGM', path: '/join/:code' });

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('No game has that invite code.');
    await page.getByRole('link', { name: 'Back to the lobby' }).click();

    await expect.element(page.getByText('Now at /lobby')).toBeVisible();
  });
});
