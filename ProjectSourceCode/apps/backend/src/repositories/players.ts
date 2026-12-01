import { type DbExecutor, players, users } from '@diplomacy/db';
import type { Power } from '@diplomacy/game-types';
import { asc, eq, getTableColumns } from 'drizzle-orm';

export type PlayerSeat = typeof players.$inferSelect;
export type PlayerWithUsername = PlayerSeat & { username: string | null };

export interface PlayerRepository {
  /** Seats a user or AI into a game. Returns null when the seat (or power) is already taken. */
  addSeat(input: {
    gameId: string;
    userId: string | null;
    isAi?: boolean;
    power?: Power;
  }): Promise<PlayerSeat | null>;

  /** Removes a seat, with the chat messages it sent and received. */
  removeSeat(playerId: string): Promise<void>;

  /** Gives a seated player their power when the game starts. */
  assignPower(playerId: string, power: Power): Promise<void>;

  /** Clears the player's missed-phase count; any order submission counts as activity. */
  resetAfkCounter(playerId: string): Promise<void>;

  /** Lists every seat in a game, in the order players joined. */
  findByGame(gameId: string): Promise<PlayerSeat[]>;

  /** Lists every seat in a game including the users' usernames in join order */
  listWithUsernamesByGame(gameId: string): Promise<PlayerWithUsername[]>;

  /** Retrieves a user's seat in a specific game. */
  findByUserInGame(input: { gameId: string; userId: string }): Promise<PlayerSeat | null>;

  /** Retrieves a set by id if it belongs to the specific game */
  findInGame(input: { gameId: string; playerId: string }): Promise<PlayerSeat | null>;
}

export function createPlayerRepository(db: DbExecutor): PlayerRepository {
  return {
    async addSeat({ gameId, userId, isAi = false, power }) {
      const [row] = await db
        .insert(players)
        .values({ gameId, userId, isAi, power })
        .onConflictDoNothing()
        .returning();

      return row ?? null;
    },

    async removeSeat(playerId) {
      await db.delete(players).where(eq(players.id, playerId));
    },

    async assignPower(playerId, power) {
      await db.update(players).set({ power }).where(eq(players.id, playerId));
    },

    async resetAfkCounter(playerId) {
      await db.update(players).set({ afkCounter: 0 }).where(eq(players.id, playerId));
    },

    async findByGame(gameId) {
      return db.query.players.findMany({
        where: (p, { eq }) => eq(p.gameId, gameId),
        orderBy: (p, { asc }) => [asc(p.joinedAt), asc(p.id)],
      });
    },

    async listWithUsernamesByGame(gameId) {
      return db
        .select({ ...getTableColumns(players), username: users.username })
        .from(players)
        .leftJoin(users, eq(players.userId, users.id))
        .where(eq(players.gameId, gameId))
        .orderBy(asc(players.joinedAt), asc(players.id));
    },

    async findByUserInGame({ gameId, userId }) {
      const row = await db.query.players.findFirst({
        where: (p, { and, eq }) => and(eq(p.gameId, gameId), eq(p.userId, userId)),
      });
      return row ?? null;
    },

    async findInGame({ gameId, playerId }) {
      const row = await db.query.players.findFirst({
        where: (p, { and, eq }) => and(eq(p.id, playerId), eq(p.gameId, gameId)),
      });
      return row ?? null;
    },
  };
}
