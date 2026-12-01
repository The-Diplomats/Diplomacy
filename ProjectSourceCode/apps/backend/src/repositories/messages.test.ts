import { randomUUID } from 'node:crypto';

import { type DbClient, games } from '@diplomacy/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { setupTestServices, teardownTestServices } from '../test/db.js';
import { createMessageRepository, type MessageRepository } from './messages.js';
import { createPlayerRepository, type PlayerRepository } from './players.js';

let db: DbClient;
let messages: MessageRepository;
let players: PlayerRepository;
const testGameIds: string[] = [];

beforeAll(() => {
  db = setupTestServices();
  messages = createMessageRepository(db);
  players = createPlayerRepository(db);
});

afterAll(async () => {
  for (const id of testGameIds) {
    await db.delete(games).where(eq(games.id, id));
  }
  await teardownTestServices();
});

describe('message repository', () => {
  test('saves nothing once the sender or recipient seat or the game is gone', async () => {
    const gameId = await createTestGame();
    const sender = await seatAi(gameId);
    const recipient = await seatAi(gameId);

    expect(await messages.create({ gameId, fromPlayerId: sender, text: 'hi' })).not.toBeNull();
    await players.removeSeat(recipient);
    expect(
      await messages.create({ gameId, fromPlayerId: sender, toPlayerId: recipient, text: 'hi' }),
    ).toBeNull();
    await players.removeSeat(sender);
    expect(await messages.create({ gameId, fromPlayerId: sender, text: 'hi' })).toBeNull();
    expect(
      await messages.create({ gameId: randomUUID(), fromPlayerId: sender, text: 'hi' }),
    ).toBeNull();
  });
});

async function createTestGame(): Promise<string> {
  const [game] = await db
    .insert(games)
    .values({ name: `test_${randomUUID().slice(0, 8)}` })
    .returning({ id: games.id });
  if (!game) {
    throw new Error('Failed to create test game');
  }
  testGameIds.push(game.id);
  return game.id;
}

async function seatAi(gameId: string): Promise<string> {
  const seat = await players.addSeat({ gameId, userId: null, isAi: true });
  if (!seat) {
    throw new Error('Failed to seat the test player');
  }
  return seat.id;
}
