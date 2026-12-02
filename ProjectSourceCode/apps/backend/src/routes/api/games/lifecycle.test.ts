import type { GameDetail, GameList } from '@diplomacy/contracts';
import { type DbClient, games, phases } from '@diplomacy/db';
import { POWERS } from '@diplomacy/game-types';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { createTestApp, type TestApp } from '../../../test/auth-client.js';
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

describe('POST /games/:gameId/join', () => {
  test('joins a private game only with its code, in any case', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Code needed', private: true });
    const { client: friend } = await signedInUser();

    expect((await friend.post(`/games/${game.id}/join`, {})).status).toBe(404);
    expect((await friend.post(`/games/${game.id}/join`, { inviteCode: 'WRONGCDE' })).status).toBe(
      404,
    );
    const joined = await friend.post(`/games/${game.id}/join`, {
      inviteCode: game.inviteCode?.toLowerCase(),
    });
    expect(joined.status).toBe(200);
    expect((joined.body as GameDetail).game.playerCount).toBe(2);
  });

  test('rejects joining twice', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    expect((await client.post(`/games/${game.id}/join`, {})).status).toBe(409);
  });

  test('starts the game when the seventh player joins', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [, , , , , last] = await joinedBy(game.id, 6);

    const detail = (await last?.get(`/games/${game.id}`))?.body as GameDetail;
    expect(detail.game.status).toBe('active');
    expect(detail.players.every((player) => !player.isAi)).toBe(true);
    expect(new Set(detail.players.map((player) => player.power)).size).toBe(7);

    const { client: late } = await signedInUser();
    expect((await late.post(`/games/${game.id}/join`, {})).status).toBe(409);
  });

  test('lets only one of two simultaneous joins take the last seat', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    await joinedBy(game.id, 5);
    const first = await signedInUser();
    const second = await signedInUser();

    const results = await Promise.all([
      first.client.post(`/games/${game.id}/join`, {}),
      second.client.post(`/games/${game.id}/join`, {}),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);

    const detail = (await client.get(`/games/${game.id}`)).body as GameDetail;
    expect(detail.players).toHaveLength(7);
    expect(detail.game.status).toBe('active');
  });
});

describe('POST /games/join', () => {
  test('joins a private game by its code alone, ignoring case and spaces', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Invite only', private: true });
    const { client: friend, userId } = await signedInUser();
    const code = game.inviteCode ?? '';

    const res = await friend.post('/games/join', {
      inviteCode: ` ${code.slice(0, 4).toLowerCase()} ${code.slice(4)} `,
    });
    expect(res.status).toBe(200);
    const detail = res.body as GameDetail;
    expect(detail.game).toMatchObject({ id: game.id, playerCount: 2, inviteCode: code });
    expect(detail.players.some((player) => player.userId === userId)).toBe(true);
  });

  test('hands a seated player the game unchanged, even once it has started', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Twice', private: true });
    const { client: friend } = await signedInUser();
    const inviteCode = game.inviteCode;
    expect((await friend.post('/games/join', { inviteCode })).status).toBe(200);

    const again = await friend.post('/games/join', { inviteCode });
    expect(again.status).toBe(200);
    expect((again.body as GameDetail).game.playerCount).toBe(2);
    expect((await client.post('/games/join', { inviteCode })).status).toBe(200);

    const { client: third } = await signedInUser();
    expect((await third.post('/games/join', { inviteCode })).status).toBe(200);
    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
    const afterStart = await friend.post('/games/join', { inviteCode });
    expect(afterStart.status).toBe(200);
    expect((afterStart.body as GameDetail).game.status).toBe('active');

    const { client: late } = await signedInUser();
    const refused = await late.post('/games/join', { inviteCode });
    expect(refused.status).toBe(409);
    expect(refused.body.detail).toMatch(/already started/);
  });

  test('finds nothing for an unknown, blank or empty code', async () => {
    const { client } = await signedInUser();

    expect((await client.post('/games/join', { inviteCode: 'NOSUCHGM' })).status).toBe(404);
    expect((await client.post('/games/join', { inviteCode: '   ' })).status).toBe(404);
    expect((await client.post('/games/join', { inviteCode: '' })).status).toBe(400);
    expect((await client.post('/games/join', {})).status).toBe(400);
  });

  test('allows ten failed codes per user, then refuses even a correct one', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Guarded', private: true });
    const { client: guesser } = await signedInUser();

    for (let guess = 0; guess < 10; guess += 1) {
      expect((await guesser.post('/games/join', { inviteCode: 'NOSUCHGM' })).status).toBe(404);
    }
    const blocked = await guesser.post('/games/join', { inviteCode: game.inviteCode });
    expect(blocked.status).toBe(429);
    expect(blocked.body.detail).toMatch(/didn't match/);
  });

  test("doesn't count successful joins toward the limit", async () => {
    const { client } = await signedInUser();
    const game = await createGame(client, { name: 'Popular', private: true });

    for (let attempt = 0; attempt < 12; attempt += 1) {
      expect((await client.post('/games/join', { inviteCode: game.inviteCode })).status).toBe(200);
    }
  });
});

describe('POST /games/:gameId/start', () => {
  test('needs the creator and at least three players', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [other] = await joinedBy(game.id, 1);

    expect((await other?.post(`/games/${game.id}/start`))?.status).toBe(403);
    const early = await client.post(`/games/${game.id}/start`);
    expect(early.status).toBe(409);
    expect(early.body.detail).toMatch(/At least 3 players/);
  });

  test('reports the players a start needs, the same count start enforces', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    expect(game.minPlayers).toBe(3);

    await db.update(games).set({ maxAiPowers: 5 }).where(eq(games.id, game.id));
    const detail = (await client.get(`/games/${game.id}`)).body as GameDetail;
    expect(detail.game.minPlayers).toBe(2);
    expect((await client.post(`/games/${game.id}/start`)).status).toBe(409);
    await joinedBy(game.id, 1);
    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
  });

  test('fills empty seats with AI, assigns every power once, and opens Spring 1901', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    await joinedBy(game.id, 2);

    const before = Date.now();
    const res = await client.post(`/games/${game.id}/start`);
    expect(res.status).toBe(200);
    const detail = res.body as GameDetail;

    expect(detail.game.status).toBe('active');
    expect(detail.players).toHaveLength(7);
    expect(detail.players.filter((player) => player.isAi)).toHaveLength(4);
    expect(detail.players.map((player) => player.power).sort()).toEqual([...POWERS].sort());

    const [phase] = await db.select().from(phases).where(eq(phases.gameId, game.id));
    expect(phase).toMatchObject({ year: 1901, season: 'spring', phaseType: 'movement' });
    expect(phase?.boardState.units).toHaveLength(22);
    const deadline = phase?.deadlineAt.getTime() ?? 0;
    expect(deadline - before).toBeGreaterThanOrEqual(86_400_000 - 5_000);

    expect((await client.post(`/games/${game.id}/start`)).status).toBe(409);
  });
});

describe('DELETE /games/:gameId', () => {
  test('lets the creator cancel a forming game, which then disappears for everyone', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [other] = await joinedBy(game.id, 1);

    expect((await client.delete(`/games/${game.id}`)).status).toBe(204);
    expect((await client.get(`/games/${game.id}`)).status).toBe(404);
    expect((await other?.get(`/games/${game.id}`))?.status).toBe(404);
    const mine = (await other?.get('/games?scope=mine'))?.body as GameList;
    expect(mine.games.map((listed) => listed.id)).not.toContain(game.id);
  });

  test('refuses other players, hides private games, and keeps started games', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [other] = await joinedBy(game.id, 2);
    const secret = await createGame(client, { name: 'Secret', private: true });
    const { client: stranger } = await signedInUser();

    expect((await other?.delete(`/games/${game.id}`))?.status).toBe(403);
    expect((await stranger.delete(`/games/${secret.id}`)).status).toBe(404);
    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
    const started = await client.delete(`/games/${game.id}`);
    expect(started.status).toBe(409);
    expect(started.body.detail).toMatch(/already started/);
  });
});

describe('POST /games/:gameId/leave', () => {
  test('frees the seat and removes the chat the player sent', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [other] = await joinedBy(game.id, 1);
    expect((await other?.post(`/games/${game.id}/messages`, { text: 'hello' }))?.status).toBe(201);

    expect((await other?.post(`/games/${game.id}/leave`))?.status).toBe(204);
    const detail = (await client.get(`/games/${game.id}`)).body as GameDetail;
    expect(detail.game.playerCount).toBe(1);
    const messages = await client.get(`/games/${game.id}/messages`);
    expect(messages.body.messages).toEqual([]);
    expect((await other?.post(`/games/${game.id}/join`, {}))?.status).toBe(200);
  });

  test('refuses the creator, non-members and started games', async () => {
    const { client } = await signedInUser();
    const game = await createGame(client);
    const [other] = await joinedBy(game.id, 2);
    const secret = await createGame(client, { name: 'Secret', private: true });
    const { client: stranger } = await signedInUser();

    const creator = await client.post(`/games/${game.id}/leave`);
    expect(creator.status).toBe(403);
    expect(creator.body.detail).toMatch(/Cancel it instead/);
    expect((await stranger.post(`/games/${game.id}/leave`)).status).toBe(403);
    expect((await stranger.post(`/games/${secret.id}/leave`)).status).toBe(404);
    expect((await client.post(`/games/${game.id}/start`)).status).toBe(200);
    expect((await other?.post(`/games/${game.id}/leave`))?.status).toBe(409);
  });
});
