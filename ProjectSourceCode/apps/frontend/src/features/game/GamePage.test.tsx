import type { OrderInput, Phase } from '@diplomacy/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { toast } from 'sonner';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { createFakeSocket } from '../../test/fake-socket';
import {
  makeDetail,
  makeGame,
  makePhase,
  makePlayer,
  problemResponse,
  signedIn,
  testUser,
  worker,
} from '../../test/msw';
import { renderWithProviders } from '../../test/render';
import { GamePage } from './GamePage';
import { currentPhaseQueryKey } from './hooks';

const SESSION_LAG_MS = 100;

type DetailInput = Parameters<typeof makeDetail>[0];

const me = makePlayer({ userId: testUser.id, username: testUser.username });
const host = makePlayer({ username: 'host' });

describe('GamePage', () => {
  test('fits the waiting room on a short phone screen, scrolling inside the card', async () => {
    await page.viewport(375, 560);
    try {
      const game = mockGame({
        game: makeGame({ private: true, inviteCode: 'TREATY22' }),
        players: [me],
      });
      await renderGame(game.id);
      await expect.element(page.getByText('TREATY22')).toBeVisible();

      const card = page.getByRole('heading', { level: 1 }).element().closest('[data-slot="card"]');
      const box = card?.getBoundingClientRect();
      expect(box?.top).toBeGreaterThanOrEqual(0);
      expect(box?.bottom).toBeLessThanOrEqual(window.innerHeight);
    } finally {
      await page.viewport(1920, 1080);
    }
  });

  test('says when a game is gone or not open to the player', async () => {
    worker.use(
      signedIn(),
      http.get('/api/games/:gameId', () => problemResponse(404, 'Game not found.')),
    );
    await renderGame(crypto.randomUUID());

    await expect.element(page.getByText('Game not found')).toBeVisible();
    await page.getByRole('link', { name: 'Back to the lobby' }).click();
    await expect.element(page.getByText('Now at /lobby')).toBeVisible();
  });

  test('shows the creator the roster and invite code, and holds Start until enough players join', async () => {
    const game = mockGame({
      game: makeGame({ private: true, inviteCode: 'TREATY22' }),
      players: [me],
    });
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);

    await expect.element(page.getByText('Waiting for players · 1/7')).toBeVisible();
    await expect.element(page.getByText('TREATY22')).toBeVisible();
    await expect.element(page.getByText('Needs 2 more players')).toBeVisible();
    expect(page.getByText('Open seat').elements()).toHaveLength(6);
    await expect.element(page.getByRole('button', { name: 'Start game' })).toBeDisabled();
    await inRoom(fake, game.id);
  });

  test('starts the game for the creator once enough players are in', async () => {
    const others = [makePlayer({ username: 'ana' }), makePlayer({ username: 'jun' })];
    const game = mockGame({ game: makeGame({ playerCount: 3 }), players: [me, ...others] });
    worker.use(
      http.post('/api/games/:gameId/start', () => {
        game.set({ ...game.detail, game: { ...game.detail.game, status: 'active' } });
        return HttpResponse.json(game.detail);
      }),
    );
    const board = mockBoard();
    await renderGame(game.id);

    await page.getByRole('button', { name: 'Start game' }).click();

    await expect.element(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await board.loaded;
  });

  test('lets a visitor join a public game, which puts them in the live room', async () => {
    const game = mockGame({ game: makeGame({ createdByUserId: host.userId }), players: [host] });
    worker.use(
      http.post('/api/games/:gameId/join', () => {
        game.set({
          game: { ...game.detail.game, playerCount: 2 },
          players: [host, me],
        });
        return HttpResponse.json(game.detail);
      }),
    );
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);

    await expect
      .element(page.getByRole('button', { name: 'Copy invite link' }))
      .not.toBeInTheDocument();
    expect(fake.joins).toEqual([]);
    await page.getByRole('button', { name: 'Join game' }).click();

    await expect.element(page.getByText('You', { exact: true })).toBeVisible();
    await expect
      .element(page.getByText('Needs 1 more player before host can start.'))
      .toBeVisible();
    await inRoom(fake, game.id);
  });

  test('refreshes the roster as players change, opens the board when the game starts, and moves on when a phase resolves', async () => {
    const game = mockGame({
      game: makeGame({ createdByUserId: host.userId, playerCount: 2 }),
      players: [host, me],
    });
    const board = mockBoard();
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    game.set({
      game: { ...game.detail.game, playerCount: 3 },
      players: [host, me, makePlayer({ username: 'kofi' })],
    });
    fake.serverEmit('players:changed', { gameId: game.id });
    await expect.element(page.getByText('kofi')).toBeVisible();

    game.set({ ...game.detail, game: { ...game.detail.game, status: 'active' } });
    fake.serverEmit('game:started', { gameId: game.id });
    await expect.element(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await expect.element(page.getByText('Spring 1901')).toBeVisible();
    await board.loaded;

    const { readiness, ...next } = makePhase({
      boardState: { ...makePhase().boardState, season: 'fall' },
    });
    board.setPhase({ ...next, readiness });
    fake.serverEmit('phase:resolved', {
      gameId: game.id,
      resolvedPhaseId: crypto.randomUUID(),
      results: {},
      nextPhase: next,
    });
    await expect.element(page.getByText('Fall 1901')).toBeVisible();
  });

  test('orders a unit by clicking it, then its target, and marks an order the server refuses', async () => {
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
    });
    mockBoard();
    const server = mockOrders([
      { action: 'hold', unit: 'par' },
      { action: 'move', unit: 'par', to: 'bur' },
      { action: 'move', unit: 'par', to: 'pic' },
    ]);
    await renderGame(game.id);
    await page.getByRole('button', { name: 'Expand orders' }).click();
    await expect.element(page.getByText('No order (holds)')).toBeVisible();

    await clickProvince('par');
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await expect.element(page.getByText('Click where the army in Paris moves.')).toBeVisible();
    await clickProvince('bur');
    await expect.element(page.getByText('moves to Burgundy')).toBeVisible();
    await expect.poll(() => server.saved).toEqual([{ action: 'move', unit: 'par', to: 'bur' }]);

    server.refuse('Paris may not hold.');
    await clickProvince('par');
    await page.getByRole('button', { name: 'Hold', exact: true }).click();
    await expect.element(page.getByText('Not saved: Paris may not hold.').first()).toBeVisible();
  });

  test('marks ready, counts down once everyone is, and votes to skip the wait', async () => {
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
    });
    const board = mockBoard();
    const phase = makePhase({ readiness: { ...makePhase().readiness, affectedCount: 2 } });
    board.setPhase(phase);
    const graceEndsAt = new Date(Date.now() + 30_000).toISOString();
    const grace = { readyCount: 2, affectedCount: 2, graceActive: true, graceEndsAt };
    worker.use(
      http.post('/api/games/:gameId/phases/:phaseId/ready', () =>
        HttpResponse.json({ ...phase.readiness, ready: true, readyCount: 1 }),
      ),
      http.post('/api/games/:gameId/phases/:phaseId/skip-grace', () =>
        HttpResponse.json({ ...phase.readiness, ...grace, ready: true, skipGraceVotes: 1 }),
      ),
    );
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    const ready = page.getByRole('button', { name: /^Ready/ });
    await ready.click();
    await expect.element(ready).toHaveAttribute('aria-pressed', 'true');
    fake.serverEmit('ready:changed', {
      gameId: game.id,
      phaseId: phase.id,
      ...grace,
      skipGraceVotes: 0,
    });
    await page.getByRole('button', { name: 'Skip wait 0/2' }).click();
    // The vote's count arrives with the broadcast, not the response.
    fake.serverEmit('skip-grace:changed', {
      gameId: game.id,
      phaseId: phase.id,
      ...grace,
      skipGraceVotes: 1,
    });
    await expect
      .element(page.getByRole('button', { name: 'Voted to skip 1/2' }))
      .toHaveAttribute('aria-disabled', 'true');
  });

  test('reloads the ready count when no broadcast can bring it', async () => {
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
    });
    const board = mockBoard();
    const phase = makePhase({ readiness: { ...makePhase().readiness, affectedCount: 2 } });
    board.setPhase(phase);
    worker.use(
      http.post('/api/games/:gameId/phases/:phaseId/ready', () => {
        board.setPhase({ ...phase, readiness: { ...phase.readiness, ready: true, readyCount: 1 } });
        return HttpResponse.json({ ...phase.readiness, ready: true, readyCount: 1 });
      }),
    );
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);
    fake.dropConnection();

    await page.getByRole('button', { name: 'Ready 0/2' }).click();

    await expect.element(page.getByRole('button', { name: 'Ready 1/2' })).toBeVisible();
  });

  test('says a phase resolved, and warns the player who missed it', async () => {
    const info = vi.spyOn(toast, 'info');
    const warning = vi.spyOn(toast, 'warning');
    onTestFinished(() => {
      info.mockRestore();
      warning.mockRestore();
    });
    const seat = { ...me, power: 'france' as const };
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [seat],
    });
    const board = mockBoard();
    const spring = makePhase();
    board.setPhase(spring);
    const fake = createFakeSocket();
    const { queryClient } = await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);
    await expect.element(page.getByRole('button', { name: /^Ready/ })).toBeVisible();

    // The server saved all of this before sending the events. Its phase answers are held, so what
    // shows next can only have come from the events.
    const next = makePhase({ boardState: { ...spring.boardState, season: 'fall' } });
    board.setPhase(next);
    game.set({ ...game.detail, players: [{ ...seat, afkCounter: 1 }] });
    let releasePhase = () => {};
    const phaseHeld = new Promise<void>((resolve) => (releasePhase = resolve));
    // Released at the end even when an assertion fails, so cleanup isn't left waiting on it.
    onTestFinished(() => releasePhase());
    worker.use(
      http.get('/api/games/:gameId/phases/current', async () => {
        await phaseHeld;
        return HttpResponse.json(next);
      }),
    );
    fake.serverEmit('phase:resolved', {
      gameId: game.id,
      resolvedPhaseId: spring.id,
      results: {},
      nextPhase: next,
    });
    fake.serverEmit('cd:changed', {
      gameId: game.id,
      playerId: seat.id,
      afkCounter: 1,
      locked: false,
    });

    await expect.element(page.getByText('Fall 1901')).toBeVisible();
    // Who must act changes with the phase, so Ready waits for the player's own readiness.
    await expect.element(page.getByRole('button', { name: /^Ready/ })).not.toBeInTheDocument();
    await expect.element(page.getByText('Nothing to order this phase')).not.toBeInTheDocument();
    expect(info).toHaveBeenCalledWith('Spring 1901 · Movement resolved', expect.anything());
    expect(warning).toHaveBeenCalledWith('You missed a phase (1 of 3)', expect.anything());
    await expect
      .element(page.getByRole('button', { name: 'France, you, missed a phase, 3 supply centres' }))
      .toBeInTheDocument();
    releasePhase();
    await expect.element(page.getByRole('button', { name: /^Ready/ })).toBeVisible();

    // A late event for an earlier resolution leaves the newer phase in place; checked on the cache
    // straight after the event, before the reload it sets off could put things back.
    fake.serverEmit('phase:resolved', {
      gameId: game.id,
      resolvedPhaseId: crypto.randomUUID(),
      results: {},
      nextPhase: spring,
    });
    expect(queryClient.getQueryData<Phase>(currentPhaseQueryKey(game.id))?.id).toBe(next.id);
  });

  test('shows a locked seat no orders, and everyone how the game ended', async () => {
    const seat = { ...me, power: 'france' as const, afkCounter: 3, locked: true };
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [seat],
    });
    mockBoard();
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    // The board has loaded, so anything missing below is missing because the seat is locked.
    await expect.element(page.getByText('Spring 1901')).toBeVisible();
    await expect.element(page.getByText('Your seat is locked.')).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Expand orders' }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: /^Ready/ })).not.toBeInTheDocument();

    fake.serverEmit('game:ended', { gameId: game.id, status: 'finished', winnerPower: 'england' });
    await expect.element(page.getByRole('heading', { name: 'England wins' })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect
      .element(page.getByRole('heading', { name: 'England wins' }))
      .not.toBeInTheDocument();
  });

  test("shows a past phase with every power's orders, then goes back to the current one", async () => {
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
    });
    const board = mockBoard();
    board.setPhase(makePhase({ boardState: { ...makePhase().boardState, season: 'fall' } }));
    const spring = makePhase();
    const resolvedAt = new Date().toISOString();
    worker.use(
      http.get('/api/games/:gameId/phases', () =>
        HttpResponse.json({
          phases: [
            { id: spring.id, year: 1901, season: 'spring', phaseType: 'movement', resolvedAt },
          ],
          nextCursor: null,
        }),
      ),
      http.get(`/api/games/:gameId/phases/${spring.id}`, () =>
        HttpResponse.json({
          id: spring.id,
          gameId: game.id,
          phaseType: 'movement',
          resolvedAt,
          boardState: spring.boardState,
          orders: [
            {
              power: 'france',
              order: { action: 'move', unit: 'par', to: 'bur' },
              result: 'bounced',
            },
            {
              power: 'germany',
              order: { action: 'move', unit: 'mun', to: 'ruh' },
              result: 'success',
            },
          ],
        }),
      ),
    );
    await renderGame(game.id);
    await expect.element(page.getByText('Fall 1901')).toBeVisible();

    await page.getByRole('button', { name: 'Open phase timeline' }).click();
    await page.getByRole('button', { name: 'Spring 1901 Movement', exact: true }).click();

    await expect.element(page.getByText('Viewing Spring 1901 · Movement')).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Expand orders' }))
      .not.toBeInTheDocument();
    // The bounced move is crossed out: one cross, drawn as two strokes over their outlines.
    await expect.poll(() => document.querySelectorAll('line[stroke="#b91c1c"]').length).toBe(2);

    await page.getByRole('button', { name: 'Back to the current phase' }).click();
    await expect.element(page.getByRole('button', { name: 'Expand orders' })).toBeVisible();
    expect(document.querySelectorAll('line[stroke="#b91c1c"]')).toHaveLength(0);
  });

  test("says when a past phase can't load, and loads it on retry", async () => {
    const game = mockGame({
      game: makeGame({ status: 'active', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
    });
    mockBoard();
    const spring = makePhase();
    const resolvedAt = new Date().toISOString();
    let failing = true;
    worker.use(
      http.get('/api/games/:gameId/phases', () =>
        HttpResponse.json({
          phases: [
            { id: spring.id, year: 1901, season: 'spring', phaseType: 'movement', resolvedAt },
          ],
          nextCursor: null,
        }),
      ),
      http.get(`/api/games/:gameId/phases/${spring.id}`, () =>
        failing
          ? problemResponse(429, 'Too many requests.')
          : HttpResponse.json({
              id: spring.id,
              gameId: game.id,
              phaseType: 'movement',
              resolvedAt,
              boardState: spring.boardState,
              orders: [],
            }),
      ),
    );
    await renderGame(game.id);
    await page.getByRole('button', { name: 'Open phase timeline' }).click();
    await page.getByRole('button', { name: 'Spring 1901 Movement', exact: true }).click();

    await expect.element(page.getByText("Couldn't load that phase.")).toBeVisible();
    failing = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect.element(page.getByText('Viewing Spring 1901 · Movement')).toBeVisible();
  });

  test('opens an ended game on the board it finished on', async () => {
    const finalBoard = { ...makePhase().boardState, season: 'fall' as const };
    const game = mockGame({
      game: makeGame({ status: 'finished', playerCount: 7 }),
      players: [{ ...me, power: 'france' }],
      finalBoard,
    });
    mockBoard();
    await renderGame(game.id);

    await expect.element(page.getByText('This game is over.')).toBeVisible();
    // The final board's own clock is a phase that never ran, so no phase is named for it.
    await expect.element(page.getByRole('button', { name: 'Open phase timeline' })).toBeVisible();
    await expect.poll(() => document.querySelectorAll('.flat-piece').length).toBeGreaterThan(0);
    await expect.element(page.getByText('Fall 1901')).not.toBeInTheDocument();
    await page.getByRole('button', { name: 'Open phase timeline' }).click();
    await expect.element(page.getByRole('button', { name: 'Final board, 1901' })).toBeVisible();
  });

  test('sends everyone back to the lobby when the game is cancelled', async () => {
    const game = mockGame({
      game: makeGame({ createdByUserId: host.userId, playerCount: 2 }),
      players: [host, me],
    });
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    fake.serverEmit('game:cancelled', { gameId: game.id });

    await expect.element(page.getByText('This game was cancelled.')).toBeVisible();
    await expect.element(page.getByText('Now at /lobby')).toBeVisible();
  });

  test('leaves the game after confirming', async () => {
    const game = mockGame({
      game: makeGame({ createdByUserId: host.userId, playerCount: 2 }),
      players: [host, me],
    });
    worker.use(
      http.post('/api/games/:gameId/leave', () => new HttpResponse(null, { status: 204 })),
    );
    await renderGame(game.id);

    await page.getByRole('button', { name: 'Leave' }).click();
    await page.getByRole('button', { name: 'Leave game' }).click();

    await expect.element(page.getByText('Now at /lobby')).toBeVisible();
  });

  test.each([
    { kind: 'public', shownMidLeave: 'Join game' },
    { kind: 'private', shownMidLeave: 'Game not found' },
  ])(
    'still goes to the lobby when a refetch sees the $kind seat gone before the leave returns',
    async ({ kind, shownMidLeave }) => {
      const game = mockGame({
        game: makeGame({
          createdByUserId: host.userId,
          playerCount: 2,
          private: kind === 'private',
        }),
        players: [host, me],
      });
      const rendered: { queryClient?: QueryClient } = {};
      worker.use(
        http.post('/api/games/:gameId/leave', async () => {
          if (kind === 'private') {
            game.remove();
          } else {
            game.set({ game: { ...game.detail.game, playerCount: 1 }, players: [host] });
          }
          await rendered.queryClient?.refetchQueries({ queryKey: ['games', game.id], exact: true });
          await expect.element(page.getByText(shownMidLeave)).toBeVisible();
          return new HttpResponse(null, { status: 204 });
        }),
      );
      rendered.queryClient = (await renderGame(game.id)).queryClient;

      await page.getByRole('button', { name: 'Leave' }).click();
      await page.getByRole('button', { name: 'Leave game' }).click();

      await expect.element(page.getByText('Now at /lobby')).toBeVisible();
    },
  );

  test('reloads the game after a reconnect, and says when reconnecting gives up', async () => {
    const game = mockGame({ game: makeGame(), players: [me] });
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    fake.dropConnection();
    game.set({ ...game.detail, game: { ...game.detail.game, name: 'Renamed while offline' } });
    fake.reconnect();
    await expect.element(page.getByText('Renamed while offline')).toBeVisible();

    fake.dropConnection();
    fake.giveUpReconnecting();
    await expect.element(page.getByText('Lost connection to the game')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  });

  test('says when the server closes the connection, which the client never retries', async () => {
    const game = mockGame({ game: makeGame(), players: [me] });
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    fake.closeFromServer();

    await expect.element(page.getByText('Lost connection to the game')).toBeVisible();
  });

  test('shows the game is gone when it was cancelled while the player was offline', async () => {
    const game = mockGame({
      game: makeGame({ createdByUserId: host.userId, playerCount: 2 }),
      players: [host, me],
    });
    const fake = createFakeSocket();
    await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);

    fake.dropConnection();
    game.remove();
    fake.refuseJoins();
    fake.reconnect();

    await expect.element(page.getByText('Game not found')).toBeVisible();
  });

  test('cancels for the creator without telling them their own game was cancelled', async () => {
    const info = vi.spyOn(toast, 'info');
    onTestFinished(() => info.mockRestore());
    const game = mockGame({ game: makeGame(), players: [me] });
    const fake = createFakeSocket();
    worker.use(
      http.delete('/api/games/:gameId', () => {
        // The room hears about it before the creator's request returns.
        fake.serverEmit('game:cancelled', { gameId: game.id });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderGame(game.id, fake.socket);

    await page.getByRole('button', { name: 'Cancel game' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel game' }).click();

    await expect.element(page.getByText('Now at /lobby')).toBeVisible();
    // The toast itself renders a tick later, so the call is what's checked.
    expect(info).not.toHaveBeenCalled();
  });

  test('shows why leaving failed, and clears it when the dialog opens again', async () => {
    const game = mockGame({
      game: makeGame({ createdByUserId: host.userId, playerCount: 2 }),
      players: [host, me],
    });
    worker.use(
      http.post('/api/games/:gameId/leave', () =>
        problemResponse(409, 'This game has already started.'),
      ),
    );
    await renderGame(game.id);

    await page.getByRole('button', { name: 'Leave' }).click();
    await page.getByRole('button', { name: 'Leave game' }).click();
    await expect.element(page.getByText('This game has already started.')).toBeVisible();
    await page.getByRole('button', { name: 'Stay' }).click();
    await page.getByRole('button', { name: 'Leave' }).click();

    await expect.element(page.getByRole('button', { name: 'Leave game' })).toBeVisible();
    await expect.element(page.getByText('This game has already started.')).not.toBeInTheDocument();
  });

  test('removes every socket listener when the page goes away', async () => {
    const game = mockGame({ game: makeGame(), players: [me] });
    const fake = createFakeSocket();
    const { result } = await renderGame(game.id, fake.socket);
    await inRoom(fake, game.id);
    expect(fake.listenerCount()).toBeGreaterThan(0);

    await result.unmount();

    expect(fake.listenerCount()).toBe(0);
  });
});

/** Socket events only reach a page that has joined the game's room. */
async function inRoom(fake: ReturnType<typeof createFakeSocket>, gameId: string) {
  await expect.poll(() => fake.joins).toContain(gameId);
}

function renderGame(gameId: string, socket = createFakeSocket().socket) {
  return renderWithProviders(<GamePage />, { route: `/game/${gameId}`, path: '/game/:id', socket });
}

/** Serves GET /api/games/:id from state a test can change, as the server would after an event. */
function mockGame(initial: DetailInput) {
  let detail = makeDetail(initial);
  let gone = false;
  let gameServed = () => {};
  const firstGameServed = new Promise<void>((resolve) => (gameServed = resolve));
  worker.use(
    // After the game, as on a slow CI runner.
    http.get('/api/auth/me', async () => {
      await firstGameServed;
      await new Promise((resolve) => setTimeout(resolve, SESSION_LAG_MS));
      return HttpResponse.json(testUser);
    }),
    http.get('/api/games/:gameId', () => {
      gameServed();
      return gone ? problemResponse(404, 'Game not found.') : HttpResponse.json(detail);
    }),
  );
  return {
    id: initial.game.id,
    get detail() {
      return detail;
    },
    set(next: DetailInput) {
      detail = makeDetail(next);
    },
    remove() {
      gone = true;
    },
  };
}

/** Serves what the board asks for once it mounts; `loaded` settles when it has asked for both. */
function mockBoard() {
  let phase = makePhase();
  let playersServed = () => {};
  let messagesServed = () => {};
  const loaded = Promise.all([
    new Promise<void>((resolve) => (playersServed = resolve)),
    new Promise<void>((resolve) => (messagesServed = resolve)),
  ]);
  worker.use(
    http.get('/api/games/:gameId/players', () => {
      playersServed();
      return HttpResponse.json({ players: [] });
    }),
    http.get('/api/games/:gameId/messages', () => {
      messagesServed();
      return HttpResponse.json({ messages: [] });
    }),
    http.get('/api/games/:gameId/phases/current', () => HttpResponse.json(phase)),
    http.get('/api/games/:gameId/phases', () =>
      HttpResponse.json({ phases: [], nextCursor: null }),
    ),
    http.get('/api/games/:gameId/phases/current/orders', () => HttpResponse.json([])),
    http.get('/api/games/:gameId/phases/current/legal-orders', () =>
      HttpResponse.json({ orders: [] }),
    ),
  );
  return {
    loaded,
    setPhase(next: Phase) {
      phase = next;
    },
  };
}

/** Serves the player's legal orders, and keeps what they save unless told to refuse it. */
function mockOrders(legal: OrderInput[]) {
  let saved: OrderInput[] = [];
  let refusal: string | undefined;
  worker.use(
    http.get('/api/games/:gameId/phases/current/legal-orders', () =>
      HttpResponse.json({ orders: legal }),
    ),
    http.get('/api/games/:gameId/phases/current/orders', () =>
      HttpResponse.json(saved.map((order) => ({ id: order.unit, order, result: null }))),
    ),
    http.put('/api/games/:gameId/phases/:phaseId/orders', async ({ request }) => {
      const { orders } = (await request.json()) as { orders: OrderInput[] };
      if (refusal) {
        return HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Invalid orders',
            status: 422,
            problems: orders.map((_, index) => ({ index, reason: refusal })),
          },
          { status: 422 },
        );
      }
      saved = orders;
      return HttpResponse.json(orders.map((order) => ({ id: order.unit, order, result: null })));
    }),
  );
  return {
    get saved() {
      return saved;
    },
    refuse(reason: string) {
      refusal = reason;
    },
  };
}

function clickProvince(id: string) {
  const province = document.getElementById(id)!;
  const { left, top, width, height } = province.getBoundingClientRect();
  const at = { clientX: left + width / 2, clientY: top + height / 2, bubbles: true };
  province.dispatchEvent(new PointerEvent('pointerdown', at));
  province.dispatchEvent(new MouseEvent('click', at));
}
