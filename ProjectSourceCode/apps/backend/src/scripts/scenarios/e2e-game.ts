import { initialBoard } from '@diplomacy/adjudicator';
import { type DbClient, games, phases, players } from '@diplomacy/db';
import { type Power, POWERS } from '@diplomacy/game-types';
import { eq } from 'drizzle-orm';

import { E2E_USER, seedE2eAuth } from './e2e-auth.js';
import { requirePassword, type ScenarioUser, upsertVerifiedUser } from './users.js';

export const E2E_ACTIVE_GAME = {
  id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000103',
  name: 'E2E Active Game',
} as const;

// Fellow humans in the active game, so it holds the minimum three humans /start requires.
export const E2E_ALLIES: readonly ScenarioUser[] = [
  {
    id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000002',
    email: 'e2e-ally-1@diplomacy.gg',
    username: 'e2e_ally_1',
  },
  {
    id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000003',
    email: 'e2e-ally-2@diplomacy.gg',
    username: 'e2e_ally_2',
  },
];

const HUMAN_POWERS: readonly [Power, Power, Power] = ['france', 'england', 'germany'];

/**
 * An active game in Spring 1901 where the e2e user plays France with two scenario allies and four
 * AI. Re-running resets it, orders included.
 */
export async function seedE2eGame(db: DbClient): Promise<void> {
  await seedE2eAuth(db);
  const password = requirePassword('E2E_USER_PASSWORD');
  for (const ally of E2E_ALLIES) {
    await upsertVerifiedUser(db, ally, password);
  }
  const humans = [E2E_USER, ...E2E_ALLIES];
  const board = initialBoard();

  await db.transaction(async (tx) => {
    // Seats, phases and orders cascade with the game, so the next inserts start clean.
    await tx.delete(games).where(eq(games.id, E2E_ACTIVE_GAME.id));
    await tx.insert(games).values({
      ...E2E_ACTIVE_GAME,
      createdByUserId: E2E_USER.id,
      status: 'active',
      startedAt: new Date(),
    });
    await tx.insert(players).values([
      ...humans.map((human, index) => ({
        gameId: E2E_ACTIVE_GAME.id,
        userId: human.id,
        power: HUMAN_POWERS[index],
      })),
      ...POWERS.filter((power) => !HUMAN_POWERS.includes(power)).map((power) => ({
        gameId: E2E_ACTIVE_GAME.id,
        userId: null,
        isAi: true,
        power,
      })),
    ]);
    await tx.insert(phases).values({
      gameId: E2E_ACTIVE_GAME.id,
      year: board.year,
      season: board.season,
      phaseType: board.phaseType,
      boardState: board,
      // Far enough out that the game never resolves and plays on between the deploys that reseed it.
      deadlineAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    });
  });
}
