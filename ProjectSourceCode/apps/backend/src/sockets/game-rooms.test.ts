import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { createSocketHarness, join } from '../test/socket-harness.js';

const harness = createSocketHarness();
const { signedInUser, createTestGame, seatPlayer, connect, send, expireSession } = harness;

beforeAll(() => harness.start());
beforeEach(() => harness.reset());
afterAll(() => harness.stop());

describe('game:join', () => {
  test('seated player can join the game room', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);

    const socket = await connect(user.cookie);

    expect(await join(socket, gameId)).toEqual({ ok: true });
  });

  test('rejects a player without a seat in the game', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();

    const socket = await connect(user.cookie);

    expect(await join(socket, gameId)).toEqual({ ok: false });
  });

  test('rejects a socket without a session', async () => {
    const gameId = await createTestGame();

    const socket = await connect();

    expect(await join(socket, gameId)).toEqual({ ok: false });
  });

  test("rejects a malformed game id and server doesn't crash", async () => {
    const user = await signedInUser();
    const socket = await connect(user.cookie);

    expect(await join(socket, 'fake-uuid')).toEqual({ ok: false });
    expect(await join(socket, 99999)).toEqual({ ok: false });

    /* Is the server still okay after that invalid input? */
    const gameId = await createTestGame();
    await seatPlayer(gameId, user.userId);
    expect(await join(socket, gameId)).toEqual({ ok: true });
  });
});

describe('logout', () => {
  test('disconnects sockets opened with a session when session ends (logout)', async () => {
    const user = await signedInUser();
    const socket = await connect(user.cookie);
    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));

    await send(user.cookie, 'post', '/auth/logout', 204);

    expect(await disconnected).toBe('io server disconnect');
  });

  test('socket whose session no longer exists cannot connect to a game', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);
    const socket = await connect(user.cookie);

    await expireSession(user.cookie);

    expect(await join(socket, gameId)).toEqual({ ok: false });
  });
});
