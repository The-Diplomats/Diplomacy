import { type DbExecutor, type PhaseInsert, type PhaseRow, phases } from '@diplomacy/db';
import { and, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';

import type { ListPage, ListPosition } from '../games/cursor.js';

export type Phase = PhaseRow;

export interface ListedPhase {
  readonly phase: Phase;
  readonly position: ListPosition;
}

export interface PhaseRepository {
  create(
    input: Omit<PhaseInsert, 'id' | 'schedulerGen' | 'resolvedAt' | 'createdAt'>,
  ): Promise<Phase>;

  /** The game's unresolved phase, if any. */
  findCurrent(gameId: string): Promise<Phase | null>;

  /** One page of the game's resolved phases, newest first. */
  listResolved(gameId: string, page: ListPage): Promise<ListedPhase[]>;

  /** The game's phase with this id, resolved or not; null if it isn't one of the game's phases. */
  findInGame(input: { gameId: string; phaseId: string }): Promise<Phase | null>;

  /** The unresolved phase of each of the given games that has one, keyed by game. */
  findCurrentForGames(gameIds: readonly string[]): Promise<Map<string, Phase>>;

  /**
   * The game's phase with this id, resolved or not, locked until the transaction ends, so a game's
   * order and readiness changes run one at a time and can't interleave with resolving the phase.
   * Once the lock is held, `resolvedAt` shows whether a resolution committed while this waited.
   */
  lockInGame(input: { gameId: string; phaseId: string }): Promise<Phase | null>;

  /**
   * Moves the scheduler generation on and records when the grace window closes, which a clock
   * change sets on entering grace and clears on leaving it. Returns the updated phase.
   */
  bumpSchedulerGen(phaseId: string, graceEndsAt: Date | null): Promise<Phase>;
}

export function createPhaseRepository(db: DbExecutor): PhaseRepository {
  return {
    async create(input) {
      const [row] = await db.insert(phases).values(input).returning();
      if (!row) {
        throw new Error('Failed to insert phase');
      }
      return row;
    },

    async findCurrent(gameId) {
      const row = await db.query.phases.findFirst({
        where: (phase, { and, eq, isNull }) =>
          and(eq(phase.gameId, gameId), isNull(phase.resolvedAt)),
      });
      return row ?? null;
    },

    async listResolved(gameId, { limit, after }) {
      const rows = await db
        .select({ phase: phases, createdAtText: sql<string>`${phases.createdAt}::text` })
        .from(phases)
        .where(and(eq(phases.gameId, gameId), isNotNull(phases.resolvedAt), olderThan(after)))
        .orderBy(sql`${phases.createdAt} DESC`, sql`${phases.id} DESC`)
        .limit(limit);
      return rows.map(({ phase, createdAtText }) => ({
        phase,
        position: { createdAt: createdAtText, id: phase.id },
      }));
    },

    async findInGame({ gameId, phaseId }) {
      const row = await db.query.phases.findFirst({
        where: (phase, { and, eq }) => and(eq(phase.id, phaseId), eq(phase.gameId, gameId)),
      });
      return row ?? null;
    },

    async findCurrentForGames(gameIds) {
      if (gameIds.length === 0) {
        return new Map();
      }
      const rows = await db
        .select()
        .from(phases)
        .where(and(inArray(phases.gameId, [...gameIds]), isNull(phases.resolvedAt)));
      return new Map(rows.map((phase) => [phase.gameId, phase]));
    },

    async lockInGame({ gameId, phaseId }) {
      const [row] = await db
        .select()
        .from(phases)
        .where(and(eq(phases.id, phaseId), eq(phases.gameId, gameId)))
        .for('update');
      return row ?? null;
    },

    async bumpSchedulerGen(phaseId, graceEndsAt) {
      const [row] = await db
        .update(phases)
        .set({ schedulerGen: sql`${phases.schedulerGen} + 1`, graceEndsAt })
        .where(eq(phases.id, phaseId))
        .returning();
      if (!row) {
        throw new Error(`No phase ${phaseId} to reschedule`);
      }
      return row;
    },
  };
}

// Keyset paging on the (game, created_at) index; the id breaks ties between phases created together.
function olderThan(after: ListPosition | undefined): SQL | undefined {
  if (after === undefined) {
    return undefined;
  }
  return sql`(${phases.createdAt}, ${phases.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`;
}
