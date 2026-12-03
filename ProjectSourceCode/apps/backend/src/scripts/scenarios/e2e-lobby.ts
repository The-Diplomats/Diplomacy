import { type DbClient, games, players } from '@diplomacy/db';
import { inArray } from 'drizzle-orm';

import { E2E_USER } from './e2e-auth.js';
import { E2E_ACTIVE_GAME, seedE2eGame } from './e2e-game.js';

export const E2E_GAMES = {
  open: { id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000101', name: 'E2E Open Table' },
  private: {
    id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000102',
    name: 'E2E Private Table',
    inviteCode: 'E2EPRVTB',
  },
  active: E2E_ACTIVE_GAME,
} as const;

/**
 * The e2e user's lobby: a public and a private game still forming, and the active game from
 * `e2e-game`. Re-running resets all three games.
 */
export async function seedE2eLobby(db: DbClient): Promise<void> {
  await seedE2eGame(db);
  const forming = [E2E_GAMES.open, E2E_GAMES.private];
  await db.transaction(async (tx) => {
    // Seats cascade with their games, so the next inserts start clean.
    await tx.delete(games).where(
      inArray(
        games.id,
        forming.map((game) => game.id),
      ),
    );
    await tx.insert(games).values([
      { ...E2E_GAMES.open, createdByUserId: E2E_USER.id },
      { ...E2E_GAMES.private, createdByUserId: E2E_USER.id, isPrivate: true },
    ]);
    await tx
      .insert(players)
      .values(forming.map((game) => ({ gameId: game.id, userId: E2E_USER.id })));
  });
}
