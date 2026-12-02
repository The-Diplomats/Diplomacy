import type { GameDetail, GameList } from '@diplomacy/contracts';
import { type DbClient, games, phases } from '@diplomacy/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { createTestApp, httpsClient, type TestApp } from '../../../test/auth-client.js';
import { capturedEmails, setupTestServices, teardownTestServices } from '../../../test/db.js';
import { createGameTestKit } from '../../../test/games.js';

let db: DbClient;
let instance: TestApp;
const { signedInUser, createGame, joinedBy, cleanup } = createGameTestKit(() => instance);

beforeAll(() => {
  db = setupTestServices();
  instance = createTestApp();
});

beforeEach(() => {
  capturedEmails.length = 0;
});

afterAll(async () => {
  await cleanup(db);
  await teardownTestServices();
});

describe('POST /games', () => {
  test('creates a public game with the creator seated', async () => {
    const { client, userId } = await signedInUser();
    const game = await createGame(client, { name: '  Spring Offensive  ' });

    expect(game).toMatchObject({
      name: 'Spring Offensive',
      status: 'forming',
      createdByUserId: userId,
      playerCount: 1,
      maxPlayers: 7,
      minPlayers: 3,
      private: false,
      currentPhase: null,
    });
    expect(game.inviteCode).toBeUndefined();
  });

  test('gives a private game an invite code', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Invite only', private: true });
    expect(game.inviteCode).toMatch(/^[A-Z2-9]{8}$/);
  });

  test('rejects a blank name and requires sign-in', async () => {
    const { client } = await signedInUser();
    expect((await client.post('/games', { name: '   ' })).status).toBe(400);
    expect((await client.post('/games', { name: 'a\u0000b' })).status).toBe(400);
    const anonymous = httpsClient(instance);
    expect((await anonymous.post('/games', { name: 'Nobody' })).status).toBe(401);
    expect((await anonymous.get('/games')).status).toBe(401);
  });
});

describe('GET /games/:gameId', () => {
  test('shows a public game to anyone signed in, without leaking the invite code', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const { client: stranger } = await signedInUser();

    const res = await stranger.get(`/games/${game.id}`);
    expect(res.status).toBe(200);
    expect((res.body as GameDetail).players).toHaveLength(1);
  });

  test('hides a private game from non-members', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Secret', private: true });
    const { client: stranger } = await signedInUser();

    expect((await stranger.get(`/games/${game.id}`)).status).toBe(404);
    const own = await client.get(`/games/${game.id}`);
    expect((own.body as GameDetail).game.inviteCode).toBe(game.inviteCode);
  });

  test('hides a public game from non-members once it starts', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    await joinedBy(game.id, 2);
    const { client: stranger } = await signedInUser();
    expect((await stranger.get(`/games/${game.id}`)).status).toBe(200);

    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
    expect((await stranger.get(`/games/${game.id}`)).status).toBe(404);
    expect((await stranger.post(`/games/${game.id}/start`)).status).toBe(404);
    expect((await client.get(`/games/${game.id}`)).status).toBe(200);
  });

  test('shows the phase in progress on the game and in my list once it starts', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Clock check' });
    await joinedBy(game.id, 2);

    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
    const [phase] = await db.select().from(phases).where(eq(phases.gameId, game.id));
    const summary = {
      id: phase?.id,
      year: 1901,
      season: 'spring',
      phaseType: 'movement',
      deadlineAt: phase?.deadlineAt.toISOString(),
    };

    const detail = (await client.get(`/games/${game.id}`)).body as GameDetail;
    expect(detail.game.currentPhase).toEqual(summary);
    const list = (await client.get('/games?scope=mine')).body as GameList;
    expect(list.games.find((listed) => listed.id === game.id)?.currentPhase).toEqual(summary);
  });
});

describe('GET /games', () => {
  test('lists my games a page at a time with no repeats', async () => {
    const { client } = await signedInUser();
    const created = [
      await createGame(client, { name: 'First' }),
      await createGame(client, { name: 'Second' }),
      await createGame(client, { name: 'Third', private: true }),
    ];

    const first = (await client.get('/games?scope=mine&limit=2')).body as GameList;
    expect(first.games.map((game) => game.name)).toEqual(['Third', 'Second']);
    expect(first.nextCursor).not.toBeNull();
    expect(first.games[0]?.inviteCode).toBeDefined();

    const second = (await client.get(`/games?scope=mine&limit=2&cursor=${first.nextCursor}`))
      .body as GameList;
    expect(second.games.map((game) => game.name)).toEqual(['First']);
    expect(second.nextCursor).toBeNull();
    expect(created).toHaveLength(3);
  });

  test('lists open public games but never private or started ones', async () => {
    const { client } = await signedInUser();
    const open = await createGame(client, { name: 'Open table' });
    const hidden = await createGame(client, { name: 'Closed table', private: true });
    const { client: stranger } = await signedInUser();

    const res = (await stranger.get('/games?scope=open&limit=100')).body as GameList;
    const ids = res.games.map((game) => game.id);
    expect(ids).toContain(open.id);
    expect(ids).not.toContain(hidden.id);
    expect(res.games.every((game) => game.status === 'forming' && !game.private)).toBe(true);
  });

  test("leaves games I'm already in out of the open list", async () => {
    const { client } = await signedInUser();
    const own = await createGame(client, { name: 'My table' });
    const { client: stranger } = await signedInUser();

    const mine = (await client.get('/games?scope=open&limit=100')).body as GameList;
    expect(mine.games.map((game) => game.id)).not.toContain(own.id);
    const theirs = (await stranger.get('/games?scope=open&limit=100')).body as GameList;
    expect(theirs.games.map((game) => game.id)).toContain(own.id);
    const ended = (await stranger.get('/games?scope=open&state=ended')).body as GameList;
    expect(ended.games).toEqual([]);
  });

  test('lists my ongoing games by default and ended ones on request', async () => {
    const { client } = await signedInUser();
    const forming = await createGame(client, { name: 'Forming' });
    const finished = await createGame(client, { name: 'Finished' });
    const abandoned = await createGame(client, { name: 'Abandoned' });
    await db.update(games).set({ status: 'finished' }).where(eq(games.id, finished.id));
    await db.update(games).set({ status: 'abandoned' }).where(eq(games.id, abandoned.id));

    const ongoing = (await client.get('/games?scope=mine')).body as GameList;
    expect(ongoing.games.map((game) => game.id)).toEqual([forming.id]);
    const ended = (await client.get('/games?scope=mine&state=ended')).body as GameList;
    expect(ended.games.map((game) => game.id)).toEqual([abandoned.id, finished.id]);
    expect((await client.get('/games?state=over')).status).toBe(400);
  });

  test('defaults to my games and rejects a malformed cursor', async () => {
    const { client } = await signedInUser();
    const mine = await createGame(client);
    const res = (await client.get('/games')).body as GameList;
    expect(res.games.map((game) => game.id)).toEqual([mine.id]);
    expect((await client.get('/games?cursor=not-a-cursor')).status).toBe(400);
  });

  test('keeps paging past a game deleted after its cursor was issued', async () => {
    const { client } = await signedInUser();
    const oldest = await createGame(client, { name: 'Oldest' });
    const middle = await createGame(client, { name: 'Middle' });
    await createGame(client, { name: 'Newest' });

    const first = (await client.get('/games?scope=mine&limit=2')).body as GameList;
    expect(first.games.map((game) => game.name)).toEqual(['Newest', 'Middle']);
    await db.delete(games).where(eq(games.id, middle.id));

    const second = (await client.get(`/games?scope=mine&limit=2&cursor=${first.nextCursor}`))
      .body as GameList;
    expect(second.games.map((game) => game.id)).toEqual([oldest.id]);
  });

  test('rejects cursors it did not issue, so a game id reveals nothing', async () => {
    const { client } = await signedInUser();
    const hidden = await createGame(client, { name: 'Hidden', private: true });
    const { client: stranger } = await signedInUser();
    const impossibleDate = Buffer.from(
      '2026-02-31 10:00:00.000001+00|00000000-0000-4000-8000-000000000000',
    ).toString('base64url');

    // Postgres accepts UTC offsets only up to 15 hours.
    const impossibleOffset = Buffer.from(
      '2026-11-28 22:27:05+99|00000000-0000-4000-8000-000000000000',
    ).toString('base64url');

    expect((await stranger.get(`/games?scope=open&cursor=${hidden.id}`)).status).toBe(400);
    expect((await stranger.get(`/games?scope=open&cursor=${impossibleDate}`)).status).toBe(400);
    expect((await stranger.get(`/games?scope=open&cursor=${impossibleOffset}`)).status).toBe(400);
  });
});

describe('game rate limit', () => {
  test('allows 300 game requests a minute per user, counted before validation', async () => {
    const { client } = await signedInUser();
    const other = await signedInUser();

    for (let sent = 0; sent < 300; sent += 1) {
      expect((await client.get('/games?scope=mine')).status).toBe(200);
    }
    const limited = await client.post('/games', { notAField: true });

    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
    expect(limited.headers['retry-after']).toMatch(/^\d+$/);
    expect(limited.headers.ratelimit).toBeDefined();
    expect((await other.client.get('/games?scope=mine')).status).toBe(200);
  }, 20_000);
});
