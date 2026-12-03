import type {
  GameDetail,
  LegalOrderList,
  Phase,
  PhaseHistoryList,
  ResolvedPhase,
} from '@diplomacy/contracts';
import { type DbClient, games, orders, phases } from '@diplomacy/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { createTestApp, type TestApp } from '../../../test/auth-client.js';
import { setupTestServices, teardownTestServices } from '../../../test/db.js';
import { createGameTestKit, type GameTestClient } from '../../../test/games.js';

let db: DbClient;
let instance: TestApp;
const kit = createGameTestKit(() => instance);

beforeAll(() => {
  db = setupTestServices();
  instance = createTestApp();
});

afterAll(async () => {
  await kit.cleanup(db);
  await teardownTestServices();
});

describe('GET /games/:gameId/phases', () => {
  test('lists resolved phases newest first, a page at a time, to players only', async () => {
    const { gameId, creator, spring } = await startedGame();
    await resolve(spring.id);
    const fall = await addPhase(gameId, spring, { season: 'fall', resolved: true });
    const winter = await addPhase(gameId, spring, {
      season: 'fall',
      phaseType: 'build',
      resolved: true,
    });
    await addPhase(gameId, spring, { year: 1902, resolved: false });

    const first = await creator.get(`/games/${gameId}/phases?limit=2`);
    expect(first.status).toBe(200);
    const page = first.body as PhaseHistoryList;
    expect(page.phases.map((phase) => phase.id)).toEqual([winter, fall]);
    expect(page.phases[0]).toMatchObject({ year: 1901, season: 'fall', phaseType: 'build' });
    expect(page.nextCursor).not.toBeNull();

    const second = await creator.get(
      `/games/${gameId}/phases?limit=2&cursor=${page.nextCursor ?? ''}`,
    );
    const rest = second.body as PhaseHistoryList;
    expect(rest.phases.map((phase) => phase.id)).toEqual([spring.id]);
    expect(rest.nextCursor).toBeNull();

    expect((await creator.get(`/games/${gameId}/phases?cursor=nonsense`)).status).toBe(400);
    const { client: stranger } = await kit.signedInUser();
    expect((await stranger.get(`/games/${gameId}/phases`)).status).toBe(404);
  });
});

describe('GET /games/:gameId/phases/:phaseId', () => {
  test("shows a resolved phase's board with every order and result, and refuses the open one", async () => {
    const { gameId, creator, spring } = await startedGame();
    const legal = (await creator.get(`/games/${gameId}/phases/current/legal-orders`))
      .body as LegalOrderList;
    const hold = legal.orders.find((order) => order.action === 'hold');
    await creator.put(`/games/${gameId}/phases/${spring.id}/orders`, { orders: [hold] });

    const early = await creator.get(`/games/${gameId}/phases/${spring.id}`);
    expect(early.status).toBe(409);

    await resolve(spring.id);
    const res = await creator.get(`/games/${gameId}/phases/${spring.id}`);
    expect(res.status).toBe(200);
    const resolved = res.body as ResolvedPhase;
    expect(resolved.boardState).toMatchObject({ year: 1901, season: 'spring' });
    expect(resolved.orders).toEqual([
      expect.objectContaining({ order: hold, result: 'success', power: expect.any(String) }),
    ]);

    const other = await startedGame();
    expect((await creator.get(`/games/${gameId}/phases/${other.spring.id}`)).status).toBe(404);
    const { client: stranger } = await kit.signedInUser();
    expect((await stranger.get(`/games/${gameId}/phases/${spring.id}`)).status).toBe(404);
  });
});

describe('GameDetail.finalBoard', () => {
  test('is null while a game is on, and the last board once it has ended', async () => {
    const { gameId, creator, spring } = await startedGame();
    const before = (await creator.get(`/games/${gameId}`)).body as GameDetail;
    expect(before.finalBoard).toBeNull();

    await db
      .update(games)
      .set({ status: 'finished', finishedAt: new Date(), finalBoardState: spring.boardState })
      .where(eq(games.id, gameId));
    const after = (await creator.get(`/games/${gameId}`)).body as GameDetail;
    expect(after.finalBoard).toMatchObject({ year: 1901, season: 'spring' });
  });
});

// A started game with three humans; the creator plays one of them.
async function startedGame(): Promise<{
  gameId: string;
  creator: GameTestClient;
  spring: Phase;
}> {
  const { client: creator } = await kit.signedInUser();
  const game = await kit.createGame(creator);
  await kit.joinedBy(game.id, 2);
  expect((await creator.post(`/games/${game.id}/start`)).status).toBe(200);
  const spring = (await creator.get(`/games/${game.id}/phases/current`)).body as Phase;
  return { gameId: game.id, creator, spring };
}

// Marks the phase resolved and every order in it a success, as the worker would.
async function resolve(phaseId: string): Promise<void> {
  await db.update(orders).set({ result: 'success' }).where(eq(orders.phaseId, phaseId));
  await db.update(phases).set({ resolvedAt: new Date() }).where(eq(phases.id, phaseId));
}

async function addPhase(
  gameId: string,
  from: Phase,
  {
    year = 1901,
    season = 'spring',
    phaseType = 'movement',
    resolved,
  }: {
    year?: number;
    season?: 'spring' | 'fall';
    phaseType?: Phase['phaseType'];
    resolved: boolean;
  },
): Promise<string> {
  const [row] = await db
    .insert(phases)
    .values({
      gameId,
      year,
      season,
      phaseType,
      boardState: { ...from.boardState, year, season, phaseType },
      deadlineAt: new Date(Date.now() + 86_400_000),
      resolvedAt: resolved ? new Date() : null,
    })
    .returning();
  if (!row) {
    throw new Error('Failed to insert phase');
  }
  return row.id;
}
