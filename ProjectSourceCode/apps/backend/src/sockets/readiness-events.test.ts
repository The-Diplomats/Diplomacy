import { initialBoard } from '@diplomacy/adjudicator';
import type { ReadinessCounts } from '@diplomacy/contracts';
import { games, phases, players } from '@diplomacy/db';
import type { Power } from '@diplomacy/game-types';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { type ClientSocket, createSocketHarness, join } from '../test/socket-harness.js';

const harness = createSocketHarness();
const { signedInUser, createTestGame, seatPlayer, connect, send } = harness;

beforeAll(() => harness.start());
beforeEach(() => harness.reset());
afterAll(() => harness.stop());

describe('readiness events', () => {
  test('ready:changed reaches everyone in the game', async () => {
    const gameId = await createTestGame();
    const alice = await signedInUser();
    const bob = await signedInUser();
    await seatWithPower(gameId, alice.userId, 'england');
    await seatWithPower(gameId, bob.userId, 'france');
    const phaseId = await openPhase(gameId);

    const bobSocket = await connect(bob.cookie);
    await join(bobSocket, gameId);
    const bobGets = nextEvent(bobSocket, 'ready:changed');

    await postReadiness(alice.cookie, gameId, phaseId, 'ready');

    expect(await bobGets).toMatchObject({
      gameId,
      readyCount: 1,
      affectedCount: 2,
      graceActive: false,
      skipGraceVotes: 0,
      graceEndsAt: null,
    });
  });

  test("ready:changed isn't delivered to another game", async () => {
    const gameA = await createTestGame();
    const gameB = await createTestGame();
    const user = await signedInUser();
    await seatWithPower(gameA, user.userId, 'england');
    await seatWithPower(gameB, user.userId, 'england');
    const phaseA = await openPhase(gameA);
    const phaseB = await openPhase(gameB);

    const socket = await connect(user.cookie);
    await join(socket, gameB);
    const received = nextEvent(socket, 'ready:changed');

    await postReadiness(user.cookie, gameA, phaseA, 'ready');
    await postReadiness(user.cookie, gameB, phaseB, 'ready');

    expect(await received).toMatchObject({ gameId: gameB });
  });

  test('skip-grace:changed carries the vote once everyone is ready', async () => {
    const gameId = await createTestGame();
    const alice = await signedInUser();
    const bob = await signedInUser();
    await seatWithPower(gameId, alice.userId, 'england');
    await seatWithPower(gameId, bob.userId, 'france');
    const phaseId = await openPhase(gameId);
    await postReadiness(alice.cookie, gameId, phaseId, 'ready');
    await postReadiness(bob.cookie, gameId, phaseId, 'ready');

    const bobSocket = await connect(bob.cookie);
    await join(bobSocket, gameId);
    const bobGets = nextEvent(bobSocket, 'skip-grace:changed');

    await postReadiness(alice.cookie, gameId, phaseId, 'skip-grace');

    expect(await bobGets).toMatchObject({
      gameId,
      readyCount: 2,
      graceActive: true,
      skipGraceVotes: 1,
      graceEndsAt: expect.any(String),
    });
  });
});

async function seatWithPower(gameId: string, userId: string, power: Power): Promise<void> {
  const playerId = await seatPlayer(gameId, userId);
  await harness.db().update(players).set({ power }).where(eq(players.id, playerId));
}

async function openPhase(gameId: string): Promise<string> {
  const board = initialBoard();
  const db = harness.db();
  await db.update(games).set({ status: 'active' }).where(eq(games.id, gameId));
  const [phase] = await db
    .insert(phases)
    .values({
      gameId,
      year: board.year,
      season: board.season,
      phaseType: board.phaseType,
      boardState: board,
      deadlineAt: new Date(Date.now() + 86_400_000),
    })
    .returning({ id: phases.id });
  if (!phase) {
    throw new Error('expected a phase');
  }
  return phase.id;
}

function nextEvent(
  socket: ClientSocket,
  event: 'ready:changed' | 'skip-grace:changed',
): Promise<ReadinessCounts> {
  return new Promise((resolve) => socket.once(event, resolve));
}

function postReadiness(
  cookie: string,
  gameId: string,
  phaseId: string,
  action: 'ready' | 'skip-grace',
) {
  return send(cookie, 'post', `/games/${gameId}/phases/${phaseId}/${action}`, 200);
}
