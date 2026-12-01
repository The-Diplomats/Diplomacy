import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { resetAuthRateLimits } from '../middleware/auth-rate-limits.js';
import { createSocketHarness, join, roundTrip } from '../test/socket-harness.js';

const harness = createSocketHarness();
const {
  signedInUser,
  registeredUserId,
  createTestGame,
  createPrivateGame,
  seatPlayer,
  connect,
  send,
} = harness;

beforeAll(() => harness.start());
beforeEach(() => harness.reset());
afterAll(() => harness.stop());

describe('game:cancelled', () => {
  test('cancelling a game tells the players in it', async () => {
    const alice = await signedInUser();
    const bob = await signedInUser();
    const gameId = await createTestGame(alice.userId);
    await seatPlayer(gameId, alice.userId);
    await seatPlayer(gameId, bob.userId);

    const bobSocket = await connect(bob.cookie);
    await join(bobSocket, gameId);
    const bobGets = new Promise((resolve) => bobSocket.once('game:cancelled', resolve));

    await send(alice.cookie, 'delete', `/games/${gameId}`, 204);

    expect(await bobGets).toEqual({ gameId });
  });
});

describe('players:changed and game:started', () => {
  test('a join tells the players already in the game', async () => {
    const alice = await signedInUser();
    const bob = await signedInUser();
    const gameId = await createTestGame(alice.userId);
    await seatPlayer(gameId, alice.userId);

    const aliceSocket = await connect(alice.cookie);
    await join(aliceSocket, gameId);
    const aliceGets = new Promise((resolve) => aliceSocket.once('players:changed', resolve));

    await send(bob.cookie, 'post', `/games/${gameId}/join`, 200, {});

    expect(await aliceGets).toEqual({ gameId });
  });

  test('a leave tells the players who stay', async () => {
    const alice = await signedInUser();
    const bob = await signedInUser();
    const gameId = await createTestGame(alice.userId);
    await seatPlayer(gameId, alice.userId);
    await seatPlayer(gameId, bob.userId);

    const aliceSocket = await connect(alice.cookie);
    await join(aliceSocket, gameId);
    const aliceGets = new Promise((resolve) => aliceSocket.once('players:changed', resolve));

    await send(bob.cookie, 'post', `/games/${gameId}/leave`, 204);

    expect(await aliceGets).toEqual({ gameId });
  });

  test('starting the game tells everyone in it', async () => {
    const alice = await signedInUser();
    const bob = await signedInUser();
    const carol = await signedInUser();
    const gameId = await createTestGame(alice.userId);
    for (const player of [alice, bob, carol]) {
      await seatPlayer(gameId, player.userId);
    }

    const bobSocket = await connect(bob.cookie);
    await join(bobSocket, gameId);
    const bobGets = new Promise((resolve) => bobSocket.once('game:started', resolve));

    await send(alice.cookie, 'post', `/games/${gameId}/start`, 200);

    expect(await bobGets).toEqual({ gameId });
  });

  test('a join by invite code tells the players, and joining again sends nothing', async () => {
    const alice = await signedInUser();
    const bob = await signedInUser();
    const { gameId, inviteCode } = await createPrivateGame(alice.cookie);

    const aliceSocket = await connect(alice.cookie);
    await join(aliceSocket, gameId);
    const events: unknown[] = [];
    aliceSocket.on('players:changed', (payload) => events.push(payload));

    await send(bob.cookie, 'post', '/games/join', 200, { inviteCode });
    await send(bob.cookie, 'post', '/games/join', 200, { inviteCode });
    await roundTrip(aliceSocket);

    expect(events).toEqual([{ gameId }]);
  });

  test('the seventh join sends game:started and no roster change', async () => {
    const alice = await signedInUser();
    const gameId = await createTestGame(alice.userId);
    await seatPlayer(gameId, alice.userId);
    for (let seat = 0; seat < 5; seat += 1) {
      resetAuthRateLimits();
      await seatPlayer(gameId, await registeredUserId());
    }
    resetAuthRateLimits();
    const last = await signedInUser();

    const aliceSocket = await connect(alice.cookie);
    await join(aliceSocket, gameId);
    const events: string[] = [];
    aliceSocket.on('players:changed', () => events.push('players:changed'));
    aliceSocket.on('game:started', () => events.push('game:started'));

    await send(last.cookie, 'post', `/games/${gameId}/join`, 200, {});
    await roundTrip(aliceSocket);

    expect(events).toEqual(['game:started']);
  });
});
