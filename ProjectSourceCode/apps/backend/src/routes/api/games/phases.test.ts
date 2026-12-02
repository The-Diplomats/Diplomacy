import type {
  Game,
  GameDetail,
  LegalOrderList,
  Order,
  OrderRejection,
  Phase,
  ReadinessStatus,
} from '@diplomacy/contracts';
import { type DbClient, games, phases, players } from '@diplomacy/db';
import type { Power } from '@diplomacy/game-types';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { resetAuthRateLimits } from '../../../middleware/auth-rate-limits.js';
import { createTestApp, registerAndVerify, type TestApp } from '../../../test/auth-client.js';
import {
  capturedEmails,
  makeTestCredentials,
  setupTestServices,
  teardownTestServices,
} from '../../../test/db.js';

let db: DbClient;
let instance: TestApp;
const createdGameIds: string[] = [];

beforeAll(() => {
  db = setupTestServices();
  instance = createTestApp();
});

beforeEach(() => {
  capturedEmails.length = 0;
});

afterAll(async () => {
  if (createdGameIds.length > 0) {
    await db.delete(games).where(inArray(games.id, createdGameIds));
  }
  await teardownTestServices();
});

type Client = Awaited<ReturnType<typeof registerAndVerify>>;

interface Seated {
  client: Client;
  playerId: string;
  power: Power;
}

describe('GET /games/:gameId/phases/current', () => {
  test('shows members the Spring 1901 board and their readiness, and hides it from others', async () => {
    const { gameId, humans } = await startedGame(3);
    const [first] = humans;

    const res = await first?.client.get(`/games/${gameId}/phases/current`);
    expect(res?.status).toBe(200);
    const phase = res?.body as Phase;
    expect(phase).toMatchObject({ phaseType: 'movement', resolvedAt: null });
    expect(phase.boardState).toMatchObject({ year: 1901, season: 'spring' });
    expect(phase.boardState.units).toHaveLength(22);
    // Three humans and four AI powers all have units to order.
    expect(phase.readiness).toMatchObject({ affected: true, ready: false, affectedCount: 7 });

    const stranger = await signedInUser();
    expect((await stranger.client.get(`/games/${gameId}/phases/current`)).status).toBe(404);
  });
});

describe('orders', () => {
  test('lists only the caller’s legal orders', async () => {
    const { gameId, humans } = await startedGame(3);
    const [first] = humans;
    const res = await first?.client.get(`/games/${gameId}/phases/current/legal-orders`);
    const { orders } = res?.body as LegalOrderList;
    expect(orders.length).toBeGreaterThan(0);
    const mine = await unitsOf(gameId, first?.power);
    expect(orders.every((order) => mine.includes(order.unit))).toBe(true);
  });

  test('replaces the whole set on each save, and an empty list clears it', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first] = humans;
    const legal = await legalFor(gameId, first);
    const [hold, ...rest] = legal.filter((order) => order.action === 'hold');
    const another = rest[0];
    if (!first || !hold || !another) {
      throw new Error('expected at least two units to order');
    }

    const saved = await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, {
      orders: [hold, another],
    });
    expect(saved.status).toBe(200);
    // Saved orders come back sorted by unit, from the save and from a later read alike.
    const byUnit = [hold, another].sort((first, second) => (first.unit < second.unit ? -1 : 1));
    expect((saved.body as Order[]).map(({ order }) => order)).toEqual(byUnit);
    const reread = await first.client.get(`/games/${gameId}/phases/current/orders`);
    expect((reread.body as Order[]).map(({ order }) => order)).toEqual(byUnit);

    await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [another] });
    const listed = await first.client.get(`/games/${gameId}/phases/current/orders`);
    expect((listed.body as Order[]).map(({ order }) => order)).toEqual([another]);

    await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [] });
    const cleared = await first.client.get(`/games/${gameId}/phases/current/orders`);
    expect(cleared.body).toEqual([]);
  });

  test('rejects illegal orders with 422 and leaves the saved set alone', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first, second] = humans;
    const [hold] = (await legalFor(gameId, first)).filter((order) => order.action === 'hold');
    const [foreign] = await unitsOf(gameId, second?.power);
    if (!first || !hold || !foreign) {
      throw new Error('expected units to order');
    }
    await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [hold] });

    const res = await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, {
      orders: [hold, { action: 'hold', unit: foreign }],
    });
    expect(res.status).toBe(422);
    expect((res.body as OrderRejection).problems).toEqual([
      { index: 1, reason: expect.stringContaining('belongs to') },
    ]);
    const listed = await first.client.get(`/games/${gameId}/phases/current/orders`);
    expect((listed.body as Order[]).map(({ order }) => order)).toEqual([hold]);
  });

  test('saving orders resets the AFK counter', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first] = humans;
    if (!first) {
      throw new Error('expected a player');
    }
    await db.update(players).set({ afkCounter: 2 }).where(eq(players.id, first.playerId));
    await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [] });
    const [seat] = await db.select().from(players).where(eq(players.id, first.playerId));
    expect(seat?.afkCounter).toBe(0);
  });

  test('a locked player can neither order nor count toward readiness', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first, second] = humans;
    if (!first || !second) {
      throw new Error('expected two players');
    }
    await db.update(players).set({ locked: true }).where(eq(players.id, second.playerId));

    const res = await second.client.put(`/games/${gameId}/phases/${phaseId}/orders`, {
      orders: [],
    });
    expect(res.status).toBe(403);
    const phase = (await first.client.get(`/games/${gameId}/phases/current`)).body as Phase;
    expect(phase.readiness.affectedCount).toBe(6);
  });
});

describe('readiness', () => {
  test('marking ready, un-ready, and editing orders while ready', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first] = humans;
    if (!first) {
      throw new Error('expected a player');
    }

    const ready = await first.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    expect(ready.status).toBe(200);
    expect(ready.body as ReadinessStatus).toMatchObject({
      ready: true,
      readyCount: 1,
      affectedCount: 7,
      graceActive: false,
    });

    // Changing orders withdraws ready.
    await first.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [] });
    let phase = (await first.client.get(`/games/${gameId}/phases/current`)).body as Phase;
    expect(phase.readiness).toMatchObject({ ready: false, readyCount: 0 });

    await first.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    const unready = await first.client.delete(`/games/${gameId}/phases/${phaseId}/ready`);
    expect(unready.body as ReadinessStatus).toMatchObject({ ready: false, readyCount: 0 });
    phase = (await first.client.get(`/games/${gameId}/phases/current`)).body as Phase;
    expect(phase.readiness.ready).toBe(false);
  });

  test('a player with nothing to do this phase cannot mark ready', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first] = humans;
    if (!first) {
      throw new Error('expected a player');
    }
    // Remove the player's units, as if they had been eliminated.
    const [phase] = await db.select().from(phases).where(eq(phases.gameId, gameId));
    if (!phase) {
      throw new Error('expected a phase');
    }
    const board = phase.boardState;
    await db
      .update(phases)
      .set({
        boardState: { ...board, units: board.units.filter((unit) => unit.owner !== first.power) },
      })
      .where(eq(phases.id, phase.id));

    expect((await first.client.post(`/games/${gameId}/phases/${phaseId}/ready`)).status).toBe(409);
    const legal = await first.client.get(`/games/${gameId}/phases/current/legal-orders`);
    expect((legal.body as LegalOrderList).orders).toEqual([]);
  });

  test('skip-grace opens only once everyone who must act is ready', async () => {
    const { gameId, phaseId, humans } = await startedGame(7);
    const [first, ...others] = humans;
    if (!first) {
      throw new Error('expected players');
    }
    await first.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    expect((await first.client.post(`/games/${gameId}/phases/${phaseId}/skip-grace`)).status).toBe(
      409,
    );

    for (const other of others) {
      await other.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    }
    const vote = await first.client.post(`/games/${gameId}/phases/${phaseId}/skip-grace`);
    expect(vote.status).toBe(200);
    expect(vote.body as ReadinessStatus).toMatchObject({
      readyCount: 7,
      affectedCount: 7,
      graceActive: true,
      skipGraceVotes: 1,
      graceEndsAt: expect.any(String),
    });

    // Another player un-readying ends the grace window and withdraws every vote cast in it, so
    // the next window starts with no votes.
    const [second] = others;
    const unready = await second?.client.delete(`/games/${gameId}/phases/${phaseId}/ready`);
    expect(unready?.body as ReadinessStatus).toMatchObject({
      graceActive: false,
      skipGraceVotes: 0,
      graceEndsAt: null,
    });
    const readyAgain = await second?.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    expect(readyAgain?.body as ReadinessStatus).toMatchObject({
      graceActive: true,
      skipGraceVotes: 0,
      graceEndsAt: expect.any(String),
    });

    // Editing orders while ready withdraws votes the same way.
    await first.client.post(`/games/${gameId}/phases/${phaseId}/skip-grace`);
    await second?.client.put(`/games/${gameId}/phases/${phaseId}/orders`, { orders: [] });
    const phase = (await first.client.get(`/games/${gameId}/phases/current`)).body as Phase;
    expect(phase.readiness).toMatchObject({
      graceActive: false,
      skipGraceVotes: 0,
      graceEndsAt: null,
    });
  });

  test('refuses writes to a phase that is unknown, another game’s, or already resolved', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const other = await startedGame(3);
    const [first] = humans;
    if (!first) {
      throw new Error('expected a player');
    }
    const write = (phase: string) => first.client.post(`/games/${gameId}/phases/${phase}/ready`);

    expect((await write(crypto.randomUUID())).status).toBe(404);
    expect((await write(other.phaseId)).status).toBe(404);
    expect((await write('current')).status).toBe(400);

    await db.update(phases).set({ resolvedAt: new Date() }).where(eq(phases.id, phaseId));
    const late = await write(phaseId);
    expect(late.status).toBe(409);
    expect(late.body.detail).toMatch(/already resolved/);
  });

  test('a request that waited while the phase resolved is refused, not applied to the next one', async () => {
    const { gameId, phaseId, humans } = await startedGame(3);
    const [first] = humans;
    const [current] = await db.select().from(phases).where(eq(phases.gameId, gameId));
    if (!first || !current) {
      throw new Error('expected a player and a phase');
    }

    // Stands in for the worker: hold the phase lock, resolve it and open its successor.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = (_holderPid: number) => {};
    const resolving = new Promise<number>((resolve) => {
      locked = resolve;
    });
    const resolution = db.transaction(async (transaction) => {
      await transaction.select().from(phases).where(eq(phases.id, current.id)).for('update');
      await transaction
        .update(phases)
        .set({ resolvedAt: new Date() })
        .where(eq(phases.id, current.id));
      const { id: _resolvedId, ...successor } = current;
      await transaction.insert(phases).values({ ...successor, season: 'fall', resolvedAt: null });
      const { rows } = await transaction.execute<{ pid: number }>(
        sql`SELECT pg_backend_pid() AS pid`,
      );
      locked(rows[0]?.pid ?? 0);
      await held;
    });
    const holderPid = await resolving;

    const waiting = first.client.post(`/games/${gameId}/phases/${phaseId}/ready`);
    try {
      await untilBlockedBy(holderPid);
    } finally {
      // Even when polling fails, so the lock and the request don't outlive the test.
      release();
      await Promise.allSettled([resolution, waiting]);
    }
    await resolution;

    const res = await waiting;
    expect(res.status).toBe(409);
    expect(res.body.detail).toMatch(/already resolved/);
  });
});

// Waits until some session is queued behind a lock held by the session `holderPid`.
async function untilBlockedBy(holderPid: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { rows } = await db.execute<{ waiting: number }>(
      sql`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${holderPid} = ANY(pg_blocking_pids(pid))`,
    );
    if ((rows[0]?.waiting ?? 0) > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`nothing blocked on session ${holderPid} within 5 s`);
}

async function signedInUser(): Promise<{ client: Client; userId: string }> {
  // Full games need more sign-ups than the per-IP registration limit allows in one test.
  resetAuthRateLimits();
  const client = await registerAndVerify(instance, makeTestCredentials());
  const me = await client.get('/auth/me');
  return { client, userId: me.body.id as string };
}

// A started game with `count` humans (3 to 7); AI powers fill the rest.
async function startedGame(
  count: number,
): Promise<{ gameId: string; phaseId: string; humans: Seated[] }> {
  const creator = await signedInUser();
  const created = await creator.client.post('/games', { name: 'Phase test' });
  const game = created.body as Game;
  createdGameIds.push(game.id);
  const joiners = [];
  for (let index = 1; index < count; index += 1) {
    const joiner = await signedInUser();
    await joiner.client.post(`/games/${game.id}/join`, {});
    joiners.push(joiner);
  }
  if (count < 7) {
    await creator.client.post(`/games/${game.id}/start`);
  }
  const detail = (await creator.client.get(`/games/${game.id}`)).body as GameDetail;
  const humans = [creator, ...joiners].map(({ client, userId }) => {
    const seat = detail.players.find((player) => player.userId === userId);
    if (!seat?.power) {
      throw new Error('expected every human to have a power');
    }
    return { client, playerId: seat.id, power: seat.power };
  });
  const phase = (await creator.client.get(`/games/${game.id}/phases/current`)).body as Phase;
  return { gameId: game.id, phaseId: phase.id, humans };
}

async function legalFor(gameId: string, seated: Seated | undefined) {
  const res = await seated?.client.get(`/games/${gameId}/phases/current/legal-orders`);
  return (res?.body as LegalOrderList).orders;
}

async function unitsOf(gameId: string, power: Power | undefined): Promise<string[]> {
  const [phase] = await db
    .select()
    .from(phases)
    .where(and(eq(phases.gameId, gameId)));
  return (phase?.boardState.units ?? [])
    .filter((unit) => unit.owner === power)
    .map((unit) => unit.location);
}
