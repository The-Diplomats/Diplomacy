import { type DbExecutor, phaseReadiness, type PhaseReadinessRow } from '@diplomacy/db';
import { and, eq, sql } from 'drizzle-orm';

export type Readiness = PhaseReadinessRow;

export interface PhaseReadinessRepository {
  listByPhase(phaseId: string): Promise<Readiness[]>;

  /**
   * Marks the player ready or not. Not ready also clears the player's own skip-grace vote, which
   * the database only allows while ready.
   */
  setReady(input: {
    gameId: string;
    phaseId: string;
    playerId: string;
    ready: boolean;
  }): Promise<void>;

  /** Records a skip-grace vote; the database requires the player to be ready already. */
  voteSkipGrace(input: { phaseId: string; playerId: string }): Promise<void>;

  /** Clears every skip-grace vote in the phase. */
  clearSkipGraceVotes(phaseId: string): Promise<void>;
}

export function createPhaseReadinessRepository(db: DbExecutor): PhaseReadinessRepository {
  return {
    async listByPhase(phaseId) {
      return db.select().from(phaseReadiness).where(eq(phaseReadiness.phaseId, phaseId));
    },

    async setReady({ gameId, phaseId, playerId, ready }) {
      const values = { isReady: ready, skipGraceVote: false, updatedAt: sql`now()` };
      await db
        .insert(phaseReadiness)
        .values({ gameId, phaseId, playerId, ...values })
        .onConflictDoUpdate({
          target: [phaseReadiness.phaseId, phaseReadiness.playerId],
          // Marking ready again keeps an existing skip-grace vote.
          set: ready ? { isReady: true, updatedAt: sql`now()` } : values,
        });
    },

    async clearSkipGraceVotes(phaseId) {
      await db
        .update(phaseReadiness)
        .set({ skipGraceVote: false, updatedAt: sql`now()` })
        .where(and(eq(phaseReadiness.phaseId, phaseId), eq(phaseReadiness.skipGraceVote, true)));
    },

    async voteSkipGrace({ phaseId, playerId }) {
      await db
        .update(phaseReadiness)
        .set({ skipGraceVote: true, updatedAt: sql`now()` })
        .where(and(eq(phaseReadiness.phaseId, phaseId), eq(phaseReadiness.playerId, playerId)));
    },
  };
}
