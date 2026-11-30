import {
  type DbClient,
  games,
  phaseReadiness,
  type PhaseRow,
  phases,
  players,
} from '@diplomacy/db';
import {
  ensureResolution,
  liveTrigger,
  type PhaseClockQueue,
  summarizeReadiness,
  triggerDelayMs,
} from '@diplomacy/queues';
import { and, asc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';

import { logger } from '../log.js';

// Past its deadline by this much, a phase should have resolved; a healthy one is gone in seconds.
export const OVERDUE_AFTER_MS = 5 * 60_000;

// Phases read and armed per page. A run keeps paging until none are left, so a backlog of phases
// that keep failing can't hide the ones behind it.
export const RECONCILE_PAGE_SIZE = 500;

export interface ReconcilePhasesDeps {
  db: DbClient;
  clock: PhaseClockQueue;
  pageSize?: number;
}

/**
 * Arms phases that are open well past their deadline. Every way a phase loses its job (a Redis
 * error after commit, a job that stopped retrying, lost Redis data) ends with the phase still open
 * after its deadline, so looking only at overdue phases finds them all while a healthy run reads
 * nothing. Arming is keyed by job id, so a phase whose job is merely queued behind others is left
 * alone.
 */
export function createReconcilePhasesHandler(deps: ReconcilePhasesDeps) {
  const pageSize = deps.pageSize ?? RECONCILE_PAGE_SIZE;

  return async (): Promise<void> => {
    const cutoff = new Date(Date.now() - OVERDUE_AFTER_MS);
    const totals = { overduePhases: 0, armed: 0, failed: 0 };
    // Paged by id rather than deadline: ids compare exactly, so no row can repeat or be skipped.
    let afterId: string | undefined;
    for (;;) {
      const page = await deps.db
        .select({ phase: phases })
        .from(phases)
        .innerJoin(games, eq(games.id, phases.gameId))
        .where(
          and(
            isNull(phases.resolvedAt),
            lt(phases.deadlineAt, cutoff),
            eq(games.status, 'active'),
            afterId ? gt(phases.id, afterId) : undefined,
          ),
        )
        .orderBy(asc(phases.id))
        .limit(pageSize);
      const overdue = page.map(({ phase }) => phase);
      const result = await armAll(deps, overdue);
      totals.overduePhases += overdue.length;
      totals.armed += result.armed;
      totals.failed += result.failed;
      afterId = overdue.at(-1)?.id;
      if (overdue.length < pageSize) {
        break;
      }
    }
    if (totals.overduePhases > 0) {
      logger.info(totals, 'phase clock reconciled');
    }
  };
}

async function armAll(
  deps: ReconcilePhasesDeps,
  overdue: readonly PhaseRow[],
): Promise<{ armed: number; failed: number }> {
  if (overdue.length === 0) {
    return { armed: 0, failed: 0 };
  }
  const gameIds = [...new Set(overdue.map((phase) => phase.gameId))];
  const seats = await deps.db.select().from(players).where(inArray(players.gameId, gameIds));
  const readiness = await deps.db
    .select()
    .from(phaseReadiness)
    .where(
      inArray(
        phaseReadiness.phaseId,
        overdue.map((phase) => phase.id),
      ),
    );
  const seatsByGame = groupBy(seats, (seat) => seat.gameId);
  const readinessByPhase = groupBy(readiness, (row) => row.phaseId);

  let armed = 0;
  let failed = 0;
  for (const phase of overdue) {
    // One bad phase shouldn't keep the run from the rest.
    try {
      const summary = summarizeReadiness(
        phase,
        seatsByGame.get(phase.gameId) ?? [],
        readinessByPhase.get(phase.id) ?? [],
      );
      const trigger = liveTrigger(summary);
      const data = { gameId: phase.gameId, phaseId: phase.id, trigger, gen: phase.schedulerGen };
      if (await ensureResolution(deps.clock, data, triggerDelayMs(trigger, phase.deadlineAt))) {
        armed += 1;
        logger.warn(data, 'overdue phase had no pending resolve job; armed it');
      }
    } catch (err) {
      failed += 1;
      logger.error({ err, gameId: phase.gameId, phaseId: phase.id }, 'reconciling phase failed');
    }
  }
  return { armed, failed };
}

function groupBy<Row>(rows: readonly Row[], key: (row: Row) => string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  }
  return groups;
}
