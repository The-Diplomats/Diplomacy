import { initialBoard } from '@diplomacy/adjudicator';
import { type DbClient, games, phases, players } from '@diplomacy/db';
import { type Power, POWERS } from '@diplomacy/game-types';
import { inArray } from 'drizzle-orm';

import { E2E_USER, seedE2eAuth } from './e2e-auth.js';
import { requirePassword, type ScenarioUser, upsertVerifiedUser } from './users.js';

export const E2E_GAMES = {
  open: { id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000101', name: 'E2E Open Table' },
  private: {
    id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000102',
    name: 'E2E Private Table',
    inviteCode: 'E2EPRVTB',
  },
  active: { id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000103', name: 'E2E Active Game' },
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
 * The e2e user's lobby: a public and a private game still forming, and an active game in Spring
 * 1901 where the e2e user plays France with two scenario allies and four AI. Re-running resets all
 * three games.
 */
export async function seedE2eLobby(db: DbClient): Promise<void> {
  await seedE2eAuth(db);
  const password = requirePassword('E2E_USER_PASSWORD');
  for (const ally of E2E_ALLIES) {
    await upsertVerifiedUser(db, ally, password);
  }
  const humans = [E2E_USER, ...E2E_ALLIES];
  const ids = Object.values(E2E_GAMES).map((game) => game.id);
  const board = initialBoard();

  await db.transaction(async (tx) => {
    // Seats and phases cascade with their games, so the next inserts start clean.
    await tx.delete(games).where(inArray(games.id, ids));
    await tx.insert(games).values([
      { ...E2E_GAMES.open, createdByUserId: E2E_USER.id },
      { ...E2E_GAMES.private, createdByUserId: E2E_USER.id, isPrivate: true },
      {
        ...E2E_GAMES.active,
        createdByUserId: E2E_USER.id,
        status: 'active',
        startedAt: new Date(),
      },
    ]);
    await tx.insert(players).values([
      { gameId: E2E_GAMES.open.id, userId: E2E_USER.id },
      { gameId: E2E_GAMES.private.id, userId: E2E_USER.id },
      ...humans.map((human, index) => ({
        gameId: E2E_GAMES.active.id,
        userId: human.id,
        power: HUMAN_POWERS[index],
      })),
      ...POWERS.filter((power) => !HUMAN_POWERS.includes(power)).map((power) => ({
        gameId: E2E_GAMES.active.id,
        userId: null,
        isAi: true,
        power,
      })),
    ]);
    await tx.insert(phases).values({
      gameId: E2E_GAMES.active.id,
      year: board.year,
      season: board.season,
      phaseType: board.phaseType,
      boardState: board,
      // Far enough out that no deadline fires during a test run.
      deadlineAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
  });
}
