import type { Message } from '@diplomacy/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { type ClientSocket, createSocketHarness, join, roundTrip } from '../test/socket-harness.js';

const harness = createSocketHarness();
const { signedInUser, createTestGame, seatPlayer, connect, send } = harness;

beforeAll(() => harness.start());
beforeEach(() => harness.reset());
afterAll(() => harness.stop());

describe('message:new', () => {
  test('delives a message to the other players in the room', async () => {
    const gameId = await createTestGame();
    const sender = await signedInUser();
    const receiver = await signedInUser();
    await seatPlayer(gameId, sender.userId);
    await seatPlayer(gameId, receiver.userId);

    const socket = await connect(receiver.cookie);
    await join(socket, gameId);
    const received_msg = nextMessage(socket);

    await postMessage(sender.cookie, gameId, 'This is a public room message');

    expect(await received_msg).toMatchObject({ gameId, text: 'This is a public room message' });
  });

  test("messages aren't delivered from one game to another", async () => {
    const gameA = await createTestGame();
    const gameB = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameA, user.userId);
    await seatPlayer(gameB, user.userId);

    const socket = await connect(user.cookie);
    await join(socket, gameB);
    const received_msg = nextMessage(socket);

    await postMessage(user.cookie, gameA, 'to game A');
    await postMessage(user.cookie, gameB, 'to game B');

    expect(await received_msg).toMatchObject({ gameId: gameB, text: 'to game B' });
  });

  test('a player who leaves stops getting the game chat', async () => {
    const gameId = await createTestGame();
    const alice = await signedInUser();
    const bob = await signedInUser();
    await seatPlayer(gameId, alice.userId);
    await seatPlayer(gameId, bob.userId);

    const aliceSocket = await connect(alice.cookie);
    const bobSocket = await connect(bob.cookie);
    await join(aliceSocket, gameId);
    await join(bobSocket, gameId);
    const bobGot: Message[] = [];
    bobSocket.on('message:new', (message) => bobGot.push(message));

    await send(bob.cookie, 'post', `/games/${gameId}/leave`, 204);
    const aliceGets = nextMessage(aliceSocket);
    await postMessage(alice.cookie, gameId, 'after bob left');
    await aliceGets;
    await roundTrip(bobSocket);

    expect(bobGot).toEqual([]);
  });
});

describe('message:dm', () => {
  test('message sent to sender and recipient but not others', async () => {
    const gameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    const srisha = await signedInUser();
    await seatPlayer(gameId, bob.userId);
    const noahPlayerId = await seatPlayer(gameId, noah.userId);
    const srishaPlayerId = await seatPlayer(gameId, srisha.userId);

    const bobSocket = await connect(bob.cookie);
    const noahSocket = await connect(noah.cookie);
    const srishaSocket = await connect(srisha.cookie);
    await join(bobSocket, gameId);
    await join(noahSocket, gameId);
    await join(srishaSocket, gameId);

    const bobGot = collectDms(bobSocket);
    const noahGot = collectDms(noahSocket);
    const srishaGot = collectDms(srishaSocket);

    await postDm(bob.cookie, gameId, noahPlayerId, 'to Noah only');
    await postDm(bob.cookie, gameId, srishaPlayerId, 'to Srisha only');
    await Promise.all([bobSocket, noahSocket, srishaSocket].map(roundTrip));

    expect(bobGot.map((message) => message.text)).toEqual(['to Noah only', 'to Srisha only']);
    expect(noahGot).toMatchObject([{ text: 'to Noah only', toPlayerId: noahPlayerId }]);
    expect(srishaGot).toMatchObject([{ text: 'to Srisha only', toPlayerId: srishaPlayerId }]);
  });

  test('a socket that joined with an uppercase game id still gets messages', async () => {
    const gameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    await seatPlayer(gameId, bob.userId);
    const noahPlayerId = await seatPlayer(gameId, noah.userId);

    const noahSocket = await connect(noah.cookie);
    expect(await join(noahSocket, gameId.toUpperCase())).toEqual({ ok: true });
    const noahGetsDm = nextDm(noahSocket);
    const noahGetsPublic = nextMessage(noahSocket);

    await postDm(bob.cookie, gameId, noahPlayerId, 'private');
    await postMessage(bob.cookie, gameId, 'public');

    expect(await noahGetsDm).toMatchObject({ text: 'private' });
    expect(await noahGetsPublic).toMatchObject({ text: 'public' });
  });
});

function nextMessage(socket: ClientSocket): Promise<Message> {
  return new Promise((resolve) => socket.once('message:new', resolve));
}

function nextDm(socket: ClientSocket): Promise<Message> {
  return new Promise((resolve) => socket.once('message:dm', resolve));
}

// Every DM the socket receives from now on, so a test can check nothing extra arrived.
function collectDms(socket: ClientSocket): Message[] {
  const received: Message[] = [];
  socket.on('message:dm', (message) => received.push(message));
  return received;
}

function postMessage(cookie: string, gameId: string, text: string): Promise<void> {
  return send(cookie, 'post', `/games/${gameId}/messages`, 201, { text });
}

function postDm(cookie: string, gameId: string, toPlayerId: string, text: string): Promise<void> {
  return send(cookie, 'post', `/games/${gameId}/messages/dm/${toPlayerId}`, 201, { text });
}
