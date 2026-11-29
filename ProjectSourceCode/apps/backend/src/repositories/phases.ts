import { type DbExecutor, type PhaseInsert, type PhaseRow, phases } from '@diplomacy/db';
import { and, eq, isNull } from 'drizzle-orm';

export type Phase = PhaseRow;

export interface PhaseRepository {
  create(
    input: Omit<PhaseInsert, 'id' | 'schedulerGen' | 'resolvedAt' | 'createdAt'>,
  ): Promise<Phase>;

  /** The game's unresolved phase, if any. */
  findCurrent(gameId: string): Promise<Phase | null>;

  /**
   * The game's unresolved phase, locked until the transaction ends, so a game's order and
   * readiness changes run one at a time and can't interleave with resolving the phase.
   */
  lockCurrent(gameId: string): Promise<Phase | null>;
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

    async lockCurrent(gameId) {
      const [row] = await db
        .select()
        .from(phases)
        .where(and(eq(phases.gameId, gameId), isNull(phases.resolvedAt)))
        .for('update');
      return row ?? null;
    },
  };
}
