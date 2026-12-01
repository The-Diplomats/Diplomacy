import { type DbExecutor, type GameRow, games, players } from '@diplomacy/db';
import { and, count, eq, inArray, notExists, type SQL, sql } from 'drizzle-orm';

export type Game = GameRow;
export type GameStatus = Game['status'];

// Where a game sits in the newest-first order. `createdAt` is Postgres's text form, which keeps the
// microseconds a JS Date would drop.
export interface GamePosition {
  readonly createdAt: string;
  readonly id: string;
}

export interface GamePage {
  readonly limit: number;
  // The last game of the previous page; omit for the first page.
  readonly after?: GamePosition;
}

export interface ListedGame {
  readonly game: Game;
  readonly position: GamePosition;
}

export interface GameRepository {
  create(input: {
    name: string;
    createdByUserId: string;
    isPrivate?: boolean;
    inviteCode?: string | null;
    movementDeadlineSeconds?: number;
    maxAiPowers?: number;
  }): Promise<Game>;

  findById(id: string): Promise<Game | null>;

  /**
   * Reads the game and locks its row until the transaction ends, serializing joins, starts, leaves
   * and cancels.
   */
  lockById(id: string): Promise<Game | null>;

  /** Like `lockById`, for the game that has this invite code. */
  lockByInviteCode(inviteCode: string): Promise<Game | null>;

  markActive(id: string, startedAt: Date): Promise<void>;

  /** Deletes the game; its seats, phases and chat go with it. */
  delete(id: string): Promise<void>;

  /** Public games still forming that the viewer has no seat in, newest first. */
  listOpen(
    viewerId: string,
    statuses: readonly GameStatus[],
    page: GamePage,
  ): Promise<ListedGame[]>;

  /** Games the user holds a seat in, newest first. */
  listForUser(
    userId: string,
    statuses: readonly GameStatus[],
    page: GamePage,
  ): Promise<ListedGame[]>;

  /** Seats taken per game, for the given games. */
  countPlayers(gameIds: readonly string[]): Promise<Map<string, number>>;
}

// Matches the DESC NULLS LAST ordering of games_open_idx so the open list is read straight off it.
const NEWEST_FIRST = [
  sql`${games.createdAt} DESC NULLS LAST`,
  sql`${games.id} DESC NULLS LAST`,
] as const;

const CREATED_AT_TEXT = sql<string>`${games.createdAt}::text`;

export function createGameRepository(db: DbExecutor): GameRepository {
  return {
    async create({
      name,
      createdByUserId,
      isPrivate,
      inviteCode,
      movementDeadlineSeconds,
      maxAiPowers,
    }) {
      const [row] = await db
        .insert(games)
        .values({
          name,
          createdByUserId,
          isPrivate,
          inviteCode,
          movementDeadlineSeconds,
          maxAiPowers,
        })
        .returning();

      if (!row) {
        throw new Error('Failed to insert game');
      }

      return row;
    },

    async findById(id) {
      const row = await db.query.games.findFirst({
        where: (g, { eq }) => eq(g.id, id),
      });
      return row ?? null;
    },

    async lockById(id) {
      const [row] = await db.select().from(games).where(eq(games.id, id)).for('update');
      return row ?? null;
    },

    async lockByInviteCode(inviteCode) {
      const [row] = await db
        .select()
        .from(games)
        .where(eq(games.inviteCode, inviteCode))
        .for('update');
      return row ?? null;
    },

    async markActive(id, startedAt) {
      await db.update(games).set({ status: 'active', startedAt }).where(eq(games.id, id));
    },

    async delete(id) {
      await db.delete(games).where(eq(games.id, id));
    },

    async listOpen(viewerId, statuses, { limit, after }) {
      const seated = db
        .select({ id: players.id })
        .from(players)
        .where(and(eq(players.gameId, games.id), eq(players.userId, viewerId)));
      const rows = await db
        .select({ game: games, createdAtText: CREATED_AT_TEXT })
        .from(games)
        .where(
          and(
            eq(games.status, 'forming'),
            eq(games.isPrivate, false),
            inArray(games.status, [...statuses]),
            notExists(seated),
            olderThan(after),
          ),
        )
        .orderBy(...NEWEST_FIRST)
        .limit(limit);
      return rows.map(toListedGame);
    },

    async listForUser(userId, statuses, { limit, after }) {
      const rows = await db
        .select({ game: games, createdAtText: CREATED_AT_TEXT })
        .from(games)
        .innerJoin(players, eq(players.gameId, games.id))
        .where(
          and(eq(players.userId, userId), inArray(games.status, [...statuses]), olderThan(after)),
        )
        .orderBy(...NEWEST_FIRST)
        .limit(limit);
      return rows.map(toListedGame);
    },

    async countPlayers(gameIds) {
      if (gameIds.length === 0) {
        return new Map();
      }
      const rows = await db
        .select({ gameId: players.gameId, seats: count() })
        .from(players)
        .where(inArray(players.gameId, [...gameIds]))
        .groupBy(players.gameId);
      return new Map(rows.map(({ gameId, seats }) => [gameId, seats]));
    },
  };
}

// Compares against the position the cursor carries, so no lookup is needed and a deleted or
// hidden game can't affect or reveal anything.
function olderThan(after: GamePosition | undefined): SQL | undefined {
  if (after === undefined) {
    return undefined;
  }
  return sql`(${games.createdAt}, ${games.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`;
}

function toListedGame({ game, createdAtText }: { game: Game; createdAtText: string }): ListedGame {
  return { game, position: { createdAt: createdAtText, id: game.id } };
}
