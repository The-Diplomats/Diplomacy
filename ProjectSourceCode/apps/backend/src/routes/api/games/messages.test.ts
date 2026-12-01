import { randomUUID } from 'node:crypto';

import type { Message } from '@diplomacy/contracts';
import { type DbClient, games, messages } from '@diplomacy/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { resetAuthRateLimits } from '../../../middleware/auth-rate-limits.js';
import { createPlayerRepository } from '../../../repositories/players.js';
import {
  createTestApp,
  httpsClient,
  registerAndVerify,
  type TestApp,
} from '../../../test/auth-client.js';
import {
  capturedEmails,
  makeTestCredentials,
  setupTestServices,
  teardownTestServices,
} from '../../../test/db.js';

let db: DbClient;
let instance: TestApp;
const testGameIds: string[] = [];

beforeAll(() => {
  db = setupTestServices();
  instance = createTestApp();
});

beforeEach(() => {
  capturedEmails.length = 0;
  resetAuthRateLimits();
});

afterAll(async () => {
  for (const id of testGameIds) {
    await db.delete(games).where(eq(games.id, id));
  }
  await teardownTestServices();
});

async function createTestGame(): Promise<string> {
  const [game] = await db
    .insert(games)
    .values({ name: `test_${randomUUID().slice(0, 8)}` })
    .returning({ id: games.id });
  if (!game) {
    throw new Error('Test game creation failed!');
  }
  testGameIds.push(game.id);
  return game.id;
}

/* Registers a new user and signs them in */
async function signedInUser() {
  const client = await registerAndVerify(instance, makeTestCredentials());
  const me = await client.get('/auth/me');
  return { client, userId: me.body.id as string, username: me.body.username as string };
}

async function seatPlayer(gameId: string, userId: string): Promise<string> {
  const row = await createPlayerRepository(db).addSeat({ gameId, userId });
  if (!row) {
    throw new Error('Unable to set test user!');
  }
  return row.id;
}

describe('POST /games/:gameId/messages', () => {
  // This one tests if the message saves and also ensures that whitespace before/after the message is properly trimmed.
  test('save a message and return it and sender info', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    const playerId = await seatPlayer(gameId, user.userId);

    const res = await user.client.post(`/games/${gameId}/messages`, {
      text: '  Whats up this is a test message  ',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      gameId,
      fromPlayerId: playerId,
      fromUsername: user.username,
      fromPower: null,
      toPlayerId: null,
      text: 'Whats up this is a test message',
    });
  });

  test("don't allow message creation without a session", async () => {
    const gameId = await createTestGame();

    const res = await httpsClient(instance).post(`/games/${gameId}/messages`, {
      text: ' this should not work ',
    });

    expect(res.status).toBe(401);
  });

  test("don't allow a user that isn't in the game", async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();

    const res = await user.client.post(`/games/${gameId}/messages`, {
      text: ' I am not in this game',
    });

    expect(res.status).toBe(403);
  });

  test("don't allow text that is only whitespace", async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);

    const res = await user.client.post(`/games/${gameId}/messages`, { text: '    ' });

    expect(res.status).toBe(400);
  });

  test('rejects a NUL character, in public messages and DMs', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    const playerId = await seatPlayer(gameId, user.userId);

    const publicRes = await user.client.post(`/games/${gameId}/messages`, { text: 'a\u0000b' });
    const dmRes = await user.client.post(`/games/${gameId}/messages/dm/${playerId}`, {
      text: 'a\u0000b',
    });

    expect(publicRes.status).toBe(400);
    expect(dmRes.status).toBe(400);
  });

  test('refuses a message with nothing visible, in public and DMs', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    const playerId = await seatPlayer(gameId, user.userId);

    // Zero-width space, word joiner, direction marks, the Arabic letter mark, a bidi override, the
    // combining grapheme joiner and a Hangul filler.
    for (const invisible of [
      '\u200b',
      '\u2060 ',
      '\u200e',
      '\u200f',
      '\u061c',
      '\u202e',
      '\u034f',
      '\u3164',
    ]) {
      const publicRes = await user.client.post(`/games/${gameId}/messages`, { text: invisible });
      const dmRes = await user.client.post(`/games/${gameId}/messages/dm/${playerId}`, {
        text: invisible,
      });
      expect(publicRes.status, JSON.stringify(invisible)).toBe(400);
      expect(dmRes.status, JSON.stringify(invisible)).toBe(400);
    }
  });

  test('stores chat in one normal form: look-alikes folded, hidden characters removed, emoji kept', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);

    const folded = await user.client.post(`/games/${gameId}/messages`, {
      text: '\uff46\uff55\uff43\uff4b this, \u202egnirts\u202c ok',
    });
    const emoji = await user.client.post(`/games/${gameId}/messages`, {
      text: 'family \u{1f468}\u200d\u{1f469}\u200d\u{1f467} and \u2764\ufe0f\u200d\u{1f525} 1\ufe0f\u20e3',
    });
    const overrideAfterEmoji = await user.client.post(`/games/${gameId}/messages`, {
      text: '\u{1f600}\u202eabc\u202c',
    });
    const bell = await user.client.post(`/games/${gameId}/messages`, { text: 'ding\u0007' });
    const hidden = await user.client.post(`/games/${gameId}/messages`, {
      text: 'f\u034fu\u034fc\u034fk, f\u00fack, caf\u00e9 and Mont\u00e9n\u00e9gro',
    });
    const flag = await user.client.post(`/games/${gameId}/messages`, {
      text: 'for \u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}',
    });
    const emojiLimit = await user.client.post(`/games/${gameId}/messages`, {
      text: '\u{1f600}'.repeat(1001),
    });

    expect(folded.body.text).toBe('**** this, gnirts ok');
    expect(emoji.body.text).toBe(
      'family \u{1f468}\u200d\u{1f469}\u200d\u{1f467} and \u2764\ufe0f\u200d\u{1f525} 1\ufe0f\u20e3',
    );
    expect(overrideAfterEmoji.body.text).toBe('\u{1f600}abc');
    expect(bell.status).toBe(400);
    expect(hidden.body.text).toBe('****, ****, caf\u00e9 and Mont\u00e9n\u00e9gro');
    expect(flag.body.text).toBe(
      'for \u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}',
    );
    expect(emojiLimit.status).toBe(201);
  });

  test('refuses a message over 2000 characters before the profanity filter sees it', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);

    const res = await user.client.post(`/games/${gameId}/messages`, { text: 'a'.repeat(2001) });

    expect(res.status).toBe(400);
  });

  test('masks profanity in public chat and DMs, as stored and listed', async () => {
    const gameId = await createTestGame();
    const alice = await signedInUser();
    const bob = await signedInUser();
    await seatPlayer(gameId, alice.userId);
    const bobId = await seatPlayer(gameId, bob.userId);

    const publicRes = await alice.client.post(`/games/${gameId}/messages`, {
      text: 'what the fuck, Austria. sh!t move',
    });
    const dmRes = await alice.client.post(`/games/${gameId}/messages/dm/${bobId}`, {
      text: 'what the fuck',
    });
    const listed = await bob.client.get(`/games/${gameId}/messages`);

    expect(publicRes.status).toBe(201);
    expect(publicRes.body.text).toBe('what the ****, Austria. **** move');
    expect((listed.body.messages as Message[]).map((message) => message.text)).toEqual([
      'what the ****, Austria. **** move',
    ]);
    expect(dmRes.status).toBe(201);
    expect(dmRes.body.text).toBe('what the ****');
  });

  test('reject a message post if sender is in the body (reject attempted impersonation)', async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();
    await seatPlayer(gameId, user.userId);

    const res = await user.client.post(`/games/${gameId}/messages`, {
      text: 'hi',
      fromPlayerId: randomUUID(),
    });

    expect(res.status).toBe(400);
  });
});

describe('GET /games/:gameId/messages', () => {
  test('lists public messages, oldest first, including sender usernames', async () => {
    const gameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    await seatPlayer(gameId, bob.userId);
    await seatPlayer(gameId, noah.userId);

    await bob.client.post(`/games/${gameId}/messages`, { text: 'first msg' });
    await noah.client.post(`/games/${gameId}/messages`, { text: ' second msg ' });

    const res = await bob.client.get(`/games/${gameId}/messages`);
    const list = res.body.messages as Message[];

    expect(res.status).toBe(200);
    expect(list.map((message) => message.text)).toEqual(['first msg', 'second msg']);
    expect(list.map((message) => message.fromUsername)).toEqual([bob.username, noah.username]);
  });

  test("don't allow a user with no game seat to GET messages", async () => {
    const gameId = await createTestGame();
    const user = await signedInUser();

    const res = await user.client.get(`/games/${gameId}/messages`);

    expect(res.status).toBe(403);
  });

  test('Leaves out private messages and messages from other games', async () => {
    const firstGameId = await createTestGame();
    const secondGameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    const bobSeat = await seatPlayer(firstGameId, bob.userId);
    const noahSeat = await seatPlayer(firstGameId, noah.userId);
    await seatPlayer(secondGameId, bob.userId);

    await bob.client.post(`/games/${firstGameId}/messages`, { text: 'public msg' });
    await bob.client.post(`/games/${secondGameId}/messages`, { text: 'the other game' });

    // A fabricated private message since there's no private chat yet
    await db.insert(messages).values({
      gameId: firstGameId,
      fromPlayerId: bobSeat,
      toPlayerId: noahSeat,
      text: 'private msg',
    });

    const res = await noah.client.get(`/games/${firstGameId}/messages`);
    const list = res.body.messages as Message[];

    expect(res.status).toBe(200);
    expect(list.map((message) => message.text)).toEqual(['public msg']);
  });
});

describe('DM threads', () => {
  test('a thread goes to both players and nobody else', async () => {
    const gameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    const srisha = await signedInUser();
    const bobId = await seatPlayer(gameId, bob.userId);
    const noahId = await seatPlayer(gameId, noah.userId);
    const srishaId = await seatPlayer(gameId, srisha.userId);

    await bob.client.post(`/games/${gameId}/messages/dm/${noahId}`, { text: 'bob to noah' });
    await noah.client.post(`/games/${gameId}/messages/dm/${bobId}`, { text: 'noah to bob' });
    await bob.client.post(`/games/${gameId}/messages/dm/${srishaId}`, { text: 'bob to srisha' });
    await srisha.client.post(`/games/${gameId}/messages/dm/${noahId}`, { text: 'srisha to noah' });
    await bob.client.post(`/games/${gameId}/messages`, { text: 'hello all' });

    const res = await bob.client.get(`/games/${gameId}/messages/dm/${noahId}`);

    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: Message) => m.text)).toEqual(['bob to noah', 'noah to bob']);
  });

  test('notes to self visible only to self', async () => {
    const gameId = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    const bobId = await seatPlayer(gameId, bob.userId);
    await seatPlayer(gameId, noah.userId);

    const sent = await bob.client.post(`/games/${gameId}/messages/dm/${bobId}`, {
      text: 'secret plans: ...',
    });
    expect(sent.status).toBe(201);

    const own = await bob.client.get(`/games/${gameId}/messages/dm/${bobId}`);
    expect(own.body.messages.map((m: Message) => m.text)).toEqual(['secret plans: ...']);

    const noahView = await noah.client.get(`/games/${gameId}/messages/dm/${bobId}`);
    expect(noahView.body.messages).toEqual([]);
  });

  test('rejects someone from another game', async () => {
    const gameA = await createTestGame();
    const gameB = await createTestGame();
    const bob = await signedInUser();
    const noah = await signedInUser();
    await seatPlayer(gameA, bob.userId);
    const noahInB = await seatPlayer(gameB, noah.userId);

    const res = await bob.client.post(`/games/${gameA}/messages/dm/${noahInB}`, {
      text: 'cross game message',
    });

    expect(res.status).toBe(404);
  });
});

describe('chat rate limit', () => {
  test('allows 30 messages a minute per player per game, public and DMs together', async () => {
    const gameId = await createTestGame();
    const otherGameId = await createTestGame();
    const alice = await signedInUser();
    const bob = await signedInUser();
    await seatPlayer(gameId, alice.userId);
    await seatPlayer(otherGameId, alice.userId);
    const bobId = await seatPlayer(gameId, bob.userId);

    for (let sent = 0; sent < 30; sent += 1) {
      const res =
        sent % 2 === 0
          ? await alice.client.post(`/games/${gameId}/messages`, { text: `public ${sent}` })
          : await alice.client.post(`/games/${gameId}/messages/dm/${bobId}`, {
              text: `dm ${sent}`,
            });
      expect(res.status).toBe(201);
    }
    // The API accepts a UUID in either case; another spelling must not reset the count.
    const limited = await alice.client.post(`/games/${gameId.toUpperCase()}/messages`, {
      text: 'one more',
    });
    const otherGame = await alice.client.post(`/games/${otherGameId}/messages`, { text: 'hi' });
    const otherPlayer = await bob.client.post(`/games/${gameId}/messages`, { text: 'hi' });

    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ status: 429, title: 'Too Many Requests' });
    expect(limited.headers['retry-after']).toMatch(/^\d+$/);
    expect(limited.headers.ratelimit).toBeDefined();
    expect(otherGame.status).toBe(201);
    expect(otherPlayer.status).toBe(201);
  });
});
