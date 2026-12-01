import type { Game } from '@diplomacy/contracts';
import { type DbClient, games } from '@diplomacy/db';
import { inArray } from 'drizzle-orm';
import { expect } from 'vitest';

import { resetAuthRateLimits } from '../middleware/auth-rate-limits.js';
import { registerAndVerify, type TestApp } from './auth-client.js';
import { makeTestCredentials } from './db.js';

export type GameTestClient = Awaited<ReturnType<typeof registerAndVerify>>;

/**
 * Signed-in players and games for the game route tests. Takes the app lazily because test files
 * build it in `beforeAll`; `cleanup` deletes every game the kit created.
 */
export function createGameTestKit(app: () => TestApp) {
  const createdGameIds: string[] = [];

  async function signedInUser(): Promise<{ client: GameTestClient; userId: string }> {
    // Full games need more sign-ups than the per-IP registration limit allows in one test.
    resetAuthRateLimits();
    const client = await registerAndVerify(app(), makeTestCredentials());
    const me = await client.get('/auth/me');
    return { client, userId: me.body.id as string };
  }

  async function createGame(
    client: GameTestClient,
    body: object = { name: 'Test game' },
  ): Promise<Game> {
    const res = await client.post('/games', body);
    expect(res.status).toBe(201);
    const game = res.body as Game;
    createdGameIds.push(game.id);
    return game;
  }

  async function joinedBy(gameId: string, count: number): Promise<GameTestClient[]> {
    const clients: GameTestClient[] = [];
    for (let index = 0; index < count; index += 1) {
      const { client } = await signedInUser();
      const res = await client.post(`/games/${gameId}/join`, {});
      expect(res.status).toBe(200);
      clients.push(client);
    }
    return clients;
  }

  async function cleanup(db: DbClient): Promise<void> {
    if (createdGameIds.length > 0) {
      await db.delete(games).where(inArray(games.id, createdGameIds));
    }
  }

  return { signedInUser, createGame, joinedBy, cleanup };
}
