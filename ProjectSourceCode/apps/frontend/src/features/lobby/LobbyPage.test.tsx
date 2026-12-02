import type { GameList } from '@diplomacy/contracts';
import { http, HttpResponse } from 'msw';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { makeGame, problemResponse, signedIn, worker } from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { LobbyPage } from './LobbyPage';

const HOUR = 3_600_000;
const EMPTY: GameList = { games: [], nextCursor: null };

describe('LobbyPage', () => {
  test('lists my ongoing games with their phase and the time left', async () => {
    const lists = mockLists({
      'mine:ongoing:': {
        games: [
          makeGame({
            name: 'Spring Rapid',
            status: 'active',
            playerCount: 7,
            currentPhase: {
              id: crypto.randomUUID(),
              year: 1902,
              season: 'fall',
              phaseType: 'retreat',
              deadlineAt: new Date(Date.now() + 3 * HOUR + 30_000).toISOString(),
            },
          }),
          makeGame({ name: 'Still Forming', private: true }),
        ],
        nextCursor: null,
      },
    });
    await renderLobby();

    await expect.element(page.getByText('Spring Rapid')).toBeVisible();
    await expect.element(page.getByText('Fall 1902 · Retreats')).toBeVisible();
    await expect.element(page.getByText('3h 0m')).toBeVisible();
    await expect.element(page.getByText('In progress')).toBeVisible();
    await expect.element(page.getByText('Not started yet')).toBeVisible();
    await expect.element(page.getByRole('img', { name: 'Private' })).toBeVisible();
    expect(lists.asked('mine:ongoing:')).toBe(true);
  });

  test('offers open games to join, and joining opens the game', async () => {
    const open = makeGame({ name: 'Novice Ladder', playerCount: 3 });
    mockLists({ 'open:ongoing:': { games: [open], nextCursor: null } });
    let joined = '';
    worker.use(
      http.post('/api/games/:gameId/join', ({ params }) => {
        joined = String(params.gameId);
        return HttpResponse.json({ game: { ...open, playerCount: 4 }, players: [] });
      }),
    );
    await renderLobby();

    await page.getByRole('tab', { name: 'Open games' }).click();
    await page.getByRole('button', { name: 'Join Novice Ladder' }).click();

    await expect.element(page.getByText(`Game page ${open.id}`)).toBeVisible();
    expect(joined).toBe(open.id);
  });

  test('still opens the game when a refresh drops its card mid-join, one join at a time', async () => {
    const seated = makeGame({ name: 'Seat Taken' });
    const other = makeGame({ name: 'Other Table' });
    const lists = mockLists({ 'open:ongoing:': { games: [seated, other], nextCursor: null } });
    let answerJoin = () => {};
    const joinAnswered = new Promise<void>((resolve) => (answerJoin = resolve));
    worker.use(
      http.post('/api/games/:gameId/join', async () => {
        await joinAnswered;
        return HttpResponse.json({ game: seated, players: [] });
      }),
    );
    const { queryClient } = await renderLobby();

    await page.getByRole('tab', { name: 'Open games' }).click();
    await page.getByRole('button', { name: 'Join Seat Taken' }).click();
    await expect.element(page.getByRole('button', { name: 'Join Other Table' })).toBeDisabled();
    lists.set('open:ongoing:', { games: [other], nextCursor: null });
    await queryClient.refetchQueries({ queryKey: ['games', 'list'] });
    await expect.element(page.getByText('Seat Taken')).not.toBeInTheDocument();
    answerJoin();

    await expect.element(page.getByText(`Game page ${seated.id}`)).toBeVisible();
  });

  test('refreshes the open list when a join fails, and says why', async () => {
    const full = makeGame({ name: 'Packed Table', playerCount: 6 });
    const lists = mockLists({ 'open:ongoing:': { games: [full], nextCursor: null } });
    worker.use(
      http.post('/api/games/:gameId/join', () => {
        lists.set('open:ongoing:', EMPTY);
        return problemResponse(409, 'This game is full.');
      }),
    );
    await renderLobby();

    await page.getByRole('tab', { name: 'Open games' }).click();
    await page.getByRole('button', { name: 'Join Packed Table' }).click();

    await expect.element(page.getByText('This game is full.')).toBeVisible();
    await expect.element(page.getByText('No open games right now')).toBeVisible();
  });

  test('shows ended games on request, with their own empty state', async () => {
    const lists = mockLists({ 'mine:ongoing:': { games: [makeGame()], nextCursor: null } });
    await renderLobby();

    await page.getByRole('button', { name: 'Ended' }).click();

    await expect.element(page.getByText('No finished games yet')).toBeVisible();
    expect(lists.asked('mine:ended:')).toBe(true);
  });

  test('opens on the ended filter when the URL asks for it', async () => {
    const lists = mockLists({});
    await renderWithProviders(<LobbyPage />, { route: '/lobby?show=ended', path: '/lobby' });

    await expect.element(page.getByText('No finished games yet')).toBeVisible();
    expect(lists.asked('mine:ongoing:')).toBe(false);
  });

  test('opens on the open games tab when the URL asks for it', async () => {
    const lists = mockLists({});
    await renderWithProviders(<LobbyPage />, { route: '/lobby?tab=open', path: '/lobby' });

    await expect.element(page.getByText('No open games right now')).toBeVisible();
    expect(lists.asked('open:ongoing:')).toBe(true);
  });

  test('loads the next page from the cursor and appends it', async () => {
    mockLists({
      'mine:ongoing:': { games: [makeGame({ name: 'First page' })], nextCursor: 'cursor-1' },
      'mine:ongoing:cursor-1': { games: [makeGame({ name: 'Second page' })], nextCursor: null },
    });
    await renderLobby();

    await page.getByRole('button', { name: 'Load more' }).click();

    await expect.element(page.getByText('Second page')).toBeVisible();
    await expect.element(page.getByText('First page')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  test('keeps the loaded games when the next page fails, and retries that page', async () => {
    mockLists({
      'mine:ongoing:': { games: [makeGame({ name: 'First page' })], nextCursor: 'cursor-1' },
      'mine:ongoing:cursor-1': { games: [makeGame({ name: 'Second page' })], nextCursor: null },
    });
    let serverDown = true;
    worker.use(
      http.get('/api/games', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (serverDown && cursor === 'cursor-1') {
          return problemResponse(503, 'The server is busy.');
        }
      }),
    );
    await renderLobby();

    await page.getByRole('button', { name: 'Load more' }).click();

    await expect.element(page.getByText('The server is busy.')).toBeVisible();
    await expect.element(page.getByText('First page')).toBeVisible();
    serverDown = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.element(page.getByText('Second page')).toBeVisible();
    await expect.element(page.getByText('The server is busy.')).not.toBeInTheDocument();
  });

  test("shows the server's reason when the list is rate limited", async () => {
    worker.use(
      signedIn(),
      http.get('/api/games', () =>
        problemResponse(429, 'Too many requests. Wait a minute and try again.'),
      ),
    );
    await renderLobby();

    await expect
      .element(page.getByText('Too many requests. Wait a minute and try again.'))
      .toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

function renderLobby() {
  return renderWithProviders(<LobbyPage />, { route: '/lobby', path: '/lobby' });
}

/**
 * Answers GET /api/games by what is asked for, keyed `scope:state:cursor`, so the answer doesn't
 * depend on how many times Strict Mode or a refetch asks. Unlisted keys get an empty page.
 */
function mockLists(initial: Record<string, GameList>) {
  const lists = new Map(Object.entries(initial));
  const askedFor = new Set<string>();
  worker.use(
    signedIn(),
    http.get('/api/games', ({ request }) => {
      const params = new URL(request.url).searchParams;
      const key = `${params.get('scope')}:${params.get('state')}:${params.get('cursor') ?? ''}`;
      askedFor.add(key);
      return HttpResponse.json(lists.get(key) ?? EMPTY);
    }),
  );
  return {
    asked: (key: string) => askedFor.has(key),
    set: (key: string, list: GameList) => lists.set(key, list),
  };
}
