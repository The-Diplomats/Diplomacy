import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import {
  makeDetail,
  makeGame,
  makePlayer,
  problemResponse,
  signedIn,
  testUser,
  worker,
} from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { JoinGameLinkPage } from './JoinGameLinkPage';

const me = makePlayer({ userId: testUser.id, username: testUser.username });
const host = makePlayer({ username: 'host' });

describe('JoinGameLinkPage', () => {
  test('joins once from the link and lands in the game', async () => {
    const game = makeGame({ createdByUserId: host.userId });
    let joins = 0;
    serveGame({ game, players: [host] });
    worker.use(
      http.post('/api/games/:gameId/join', () => {
        joins += 1;
        return HttpResponse.json({ game: { ...game, playerCount: 2 }, players: [host, me] });
      }),
    );
    await renderLink(game.id);

    await expect.element(page.getByText(`Game page ${game.id}`)).toBeVisible();
    expect(joins).toBe(1);
  });

  test('takes a player who already has a seat straight in, without joining again', async () => {
    const game = makeGame();
    serveGame({ game, players: [me] });
    await renderLink(game.id);

    await expect.element(page.getByText(`Game page ${game.id}`)).toBeVisible();
  });

  test('says why when the game filled up before the link was opened', async () => {
    const game = makeGame({ createdByUserId: host.userId, playerCount: 7 });
    serveGame({ game, players: [host] });
    worker.use(
      http.post('/api/games/:gameId/join', () => problemResponse(409, 'This game is full.')),
    );
    await renderLink(game.id);

    await expect.element(page.getByRole('alert')).toHaveTextContent('This game is full.');
    await expect.element(page.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

function renderLink(gameId: string) {
  return renderWithProviders(<JoinGameLinkPage />, {
    route: `/game/${gameId}/join`,
    path: '/game/:id/join',
  });
}

function serveGame(detail: Parameters<typeof makeDetail>[0]) {
  worker.use(
    signedIn(),
    http.get('/api/games/:gameId', () => HttpResponse.json(makeDetail(detail))),
  );
}
