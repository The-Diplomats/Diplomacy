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
