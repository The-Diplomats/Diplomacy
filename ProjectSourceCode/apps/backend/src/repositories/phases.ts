import { type DbExecutor, type PhaseInsert, type PhaseRow, phases } from '@diplomacy/db';

export type Phase = PhaseRow;

export interface PhaseRepository {
  create(
    input: Omit<PhaseInsert, 'id' | 'schedulerGen' | 'resolvedAt' | 'createdAt'>,
  ): Promise<Phase>;

  /** The game's unresolved phase, if any. */
  findCurrent(gameId: string): Promise<Phase | null>;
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
  };
}
