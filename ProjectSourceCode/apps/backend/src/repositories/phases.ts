import { type DbExecutor, type PhaseInsert, type PhaseRow, phases } from '@diplomacy/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

export type Phase = PhaseRow;

export interface PhaseRepository {
  create(
    input: Omit<PhaseInsert, 'id' | 'schedulerGen' | 'resolvedAt' | 'createdAt'>,
  ): Promise<Phase>;

  /** The game's unresolved phase, if any. */
  findCurrent(gameId: string): Promise<Phase | null>;

  /** The unresolved phase of each of the given games that has one, keyed by game. */
  findCurrentForGames(gameIds: readonly string[]): Promise<Map<string, Phase>>;

  /**
   * The game's unresolved phase, locked until the transaction ends, so a game's order and
   * readiness changes run one at a time and can't interleave with resolving the phase.
   */
  lockCurrent(gameId: string): Promise<Phase | null>;

  /** Increments the phase's scheduler generation and returns the new value. */
  bumpSchedulerGen(phaseId: string): Promise<number>;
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

    async lockCurrent(gameId) {
      const [row] = await db
        .select()
        .from(phases)
        .where(and(eq(phases.gameId, gameId), isNull(phases.resolvedAt)))
        .for('update');
      return row ?? null;
    },

    async bumpSchedulerGen(phaseId) {
      const [row] = await db
        .update(phases)
        .set({ schedulerGen: sql`${phases.schedulerGen} + 1` })
        .where(eq(phases.id, phaseId))
        .returning({ schedulerGen: phases.schedulerGen });
      if (!row) {
        throw new Error(`No phase ${phaseId} to reschedule`);
      }
      return row.schedulerGen;
    },
  };
}
