import { type OrderProblem, validateOrders } from '@diplomacy/adjudicator';
import type {
  DeletePhaseReadyPathParams,
  Order as OrderBody,
  OrderRejection,
  PostPhaseReadyPathParams,
  PostPhaseSkipGracePathParams,
  ProblemDetails,
  PutPhaseOrdersPathParams,
  ReadinessStatus,
  SubmitOrdersRequest,
} from '@diplomacy/contracts';
import {
  graceEndsAt,
  isGraceActive,
  planClockChange,
  readinessCounts,
  readinessStatusFor,
  type ReadinessSummary,
} from '@diplomacy/queues';
import { type Request, type Response, Router } from 'express';

import { type Failure, problem } from '../../../http/problem.js';
import type { SavedOrder } from '../../../repositories/orders.js';
import type { Phase } from '../../../repositories/phases.js';
import type { PlayerSeat } from '../../../repositories/players.js';
import { type TransactionDb, withTransaction } from '../../../services/db.js';
import { applyClockChange, type PendingClockChange } from '../../../services/phase-clock.js';
import { broadcastReadiness } from '../../../services/realtime.js';
import { currentSummary, NOT_FOUND, toOrderBody } from './phase-body.js';

const PHASE_NOT_FOUND: Failure = { status: 404, detail: 'This game has no such phase.' };
const PHASE_RESOLVED: Failure = {
  status: 409,
  detail: 'This phase has already resolved. Reload the new phase.',
};
const LOCKED: Failure = { status: 403, detail: 'Your seat is locked for missing phases.' };
const NOTHING_TO_DO: Failure = { status: 409, detail: 'You have nothing to do this phase.' };

type OrdersOutcome =
  | { kind: 'failure'; failure: Failure }
  | { kind: 'rejected'; problems: OrderProblem[] }
  // `withdrawn` holds the counts after the save un-readied the caller, or null if they weren't ready.
  | {
      kind: 'saved';
      saved: SavedOrder[];
      withdrawn: ReadinessSummary | null;
      clock: PendingClockChange | null;
    };

type ReadinessOutcome =
  | { kind: 'failure'; failure: Failure }
  | {
      kind: 'changed';
      seat: PlayerSeat;
      after: ReadinessSummary;
      clock: PendingClockChange | null;
    };

interface PhaseTarget {
  gameId: string;
  phaseId: string;
  userId: string;
}

export const phaseWritesRouter = Router();

phaseWritesRouter.put(
  '/:gameId/phases/:phaseId/orders',
  async (
    req: Request<
      PutPhaseOrdersPathParams,
      OrderBody[] | OrderRejection | ProblemDetails,
      SubmitOrdersRequest
    >,
    res: Response<OrderBody[] | OrderRejection | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId, phaseId } = req.params;
    const submitted = req.body.orders;

    const outcome = await withTransaction(async (transaction): Promise<OrdersOutcome> => {
      const target = await lockSeatAndPhase(transaction, { gameId, phaseId, userId: user.id });
      if (target.kind === 'failure') {
        return target;
      }
      const { seat, phase } = target;
      if (seat.locked || seat.power === null) {
        return { kind: 'failure', failure: LOCKED };
      }
      const problems = validateOrders(phase.boardState, seat.power, submitted);
      if (problems.length > 0) {
        return { kind: 'rejected', problems };
      }
      const saved = await transaction.orders.replaceForPlayer({
        gameId,
        phaseId: phase.id,
        playerId: seat.id,
        submitted,
      });
      await transaction.players.resetAfkCounter(seat.id);
      // Ready means "done with these orders", so changing them withdraws it.
      const before = await currentSummary(transaction, phase);
      if (!before.ready.has(seat.id)) {
        return { kind: 'saved', saved, withdrawn: null, clock: null };
      }
      await withdrawReady(transaction, { gameId, phaseId: phase.id, playerId: seat.id });
      const { after, clock } = await planClock(
        transaction,
        phase,
        before,
        await currentSummary(transaction, phase),
      );
      return { kind: 'saved', saved, withdrawn: after, clock };
    });

    if (outcome.kind === 'failure') {
      return problem(res, outcome.failure.status, outcome.failure.detail);
    }
    if (outcome.kind === 'rejected') {
      return res.status(422).json({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        detail: `${outcome.problems.length} order(s) can't be given this phase; nothing was saved.`,
        problems: outcome.problems,
      });
    }
    if (outcome.withdrawn) {
      broadcastReadiness('ready:changed', readinessCounts(outcome.withdrawn));
    }
    if (outcome.clock) {
      await applyClockChange(outcome.clock);
    }
    return res.json(outcome.saved.map(toOrderBody));
  },
);

phaseWritesRouter.post(
  '/:gameId/phases/:phaseId/ready',
  async (
    req: Request<PostPhaseReadyPathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      { ...req.params, userId: user.id },
      'ready:changed',
      async (transaction, { seat, summary }) => {
        if (!summary.affected.has(seat.id)) {
          return NOTHING_TO_DO;
        }
        await transaction.phaseReadiness.setReady({ ...readinessKey(summary, seat), ready: true });
        return null;
      },
    );
  },
);

phaseWritesRouter.delete(
  '/:gameId/phases/:phaseId/ready',
  async (
    req: Request<DeletePhaseReadyPathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      { ...req.params, userId: user.id },
      'ready:changed',
      async (transaction, { seat, summary }) => {
        if (!summary.affected.has(seat.id)) {
          return NOTHING_TO_DO;
        }
        await withdrawReady(transaction, readinessKey(summary, seat));
        return null;
      },
    );
  },
);

phaseWritesRouter.post(
  '/:gameId/phases/:phaseId/skip-grace',
  async (
    req: Request<PostPhaseSkipGracePathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      { ...req.params, userId: user.id },
      'skip-grace:changed',
      async (transaction, { seat, summary }) => {
        if (!summary.affected.has(seat.id)) {
          return NOTHING_TO_DO;
        }
        if (!isGraceActive(summary)) {
          return {
            status: 409,
            detail: 'The grace period starts only once everyone who must act is ready.',
          };
        }
        await transaction.phaseReadiness.voteSkipGrace({
          phaseId: summary.phase.id,
          playerId: seat.id,
        });
        return null;
      },
    );
  },
);

/**
 * Locks the phase, applies `change`, and after the commit sends the caller their new readiness and
 * everyone in the game the new counts.
 */
async function changeReadiness(
  res: Response<ReadinessStatus | ProblemDetails>,
  target: PhaseTarget,
  event: 'ready:changed' | 'skip-grace:changed',
  change: (
    transaction: TransactionDb,
    current: { seat: PlayerSeat; summary: ReadinessSummary },
  ) => Promise<Failure | null>,
) {
  const outcome = await withTransaction(async (transaction): Promise<ReadinessOutcome> => {
    const locked = await lockSeatAndPhase(transaction, target);
    if (locked.kind === 'failure') {
      return locked;
    }
    const { seat, phase } = locked;
    const before = await currentSummary(transaction, phase);
    const failure = await change(transaction, { seat, summary: before });
    if (failure) {
      return { kind: 'failure', failure };
    }
    // Counted under the phase lock, so the broadcast is exactly the state this change produced.
    const { after, clock } = await planClock(
      transaction,
      phase,
      before,
      await currentSummary(transaction, phase),
    );
    return { kind: 'changed', seat, after, clock };
  });
  if (outcome.kind === 'failure') {
    return problem(res, outcome.failure.status, outcome.failure.detail);
  }
  broadcastReadiness(event, readinessCounts(outcome.after));
  if (outcome.clock) {
    await applyClockChange(outcome.clock);
  }
  return res.json(readinessStatusFor(outcome.after, outcome.seat.id));
}

/**
 * Decides, under the phase lock, whether this change flips the armed resolve trigger. If it does,
 * the scheduler generation moves on and the grace window opens or closes in the same transaction,
 * so any job queued for the old generation is ignored even if removing it fails. `after` comes back
 * with the updated phase, so the counts it reports carry the new grace end.
 */
async function planClock(
  transaction: TransactionDb,
  phase: Phase,
  before: ReadinessSummary,
  after: ReadinessSummary,
): Promise<{ after: ReadinessSummary; clock: PendingClockChange | null }> {
  const change = planClockChange(before, after);
  if (!change) {
    return { after, clock: null };
  }
  const updated = await transaction.phases.bumpSchedulerGen(
    phase.id,
    graceEndsAt(change, phase.graceEndsAt),
  );
  return {
    after: { ...after, phase: updated },
    clock: {
      phase: updated,
      change,
      previousGen: phase.schedulerGen,
      nextGen: updated.schedulerGen,
    },
  };
}

interface ReadinessKey {
  gameId: string;
  phaseId: string;
  playerId: string;
}

function readinessKey(summary: ReadinessSummary, seat: PlayerSeat): ReadinessKey {
  return { gameId: summary.phase.gameId, phaseId: summary.phase.id, playerId: seat.id };
}

// Anyone becoming not ready ends the grace window, so every skip-grace vote cast in it is
// withdrawn too: a vote counts only within the window it was cast in.
async function withdrawReady(transaction: TransactionDb, key: ReadinessKey): Promise<void> {
  await transaction.phaseReadiness.setReady({ ...key, ready: false });
  await transaction.phaseReadiness.clearSkipGraceVotes(key.phaseId);
}

/**
 * The caller's seat and the phase they named, with the phase locked. Membership is checked before
 * taking the lock, so outsiders can't hold up a game; the seat is read again under the lock, so a
 * seat the worker locked in a resolution that just committed is seen as locked. A phase that
 * resolved, before the request or while it waited on the lock, is refused: the request was meant
 * for it, not for the phase that followed.
 */
async function lockSeatAndPhase(
  transaction: TransactionDb,
  { gameId, phaseId, userId }: PhaseTarget,
): Promise<
  { kind: 'locked'; seat: PlayerSeat; phase: Phase } | { kind: 'failure'; failure: Failure }
> {
  if (!(await transaction.players.findByUserInGame({ gameId, userId }))) {
    return { kind: 'failure', failure: NOT_FOUND };
  }
  const phase = await transaction.phases.lockInGame({ gameId, phaseId });
  if (!phase) {
    return { kind: 'failure', failure: PHASE_NOT_FOUND };
  }
  if (phase.resolvedAt) {
    return { kind: 'failure', failure: PHASE_RESOLVED };
  }
  const seat = await transaction.players.findByUserInGame({ gameId, userId });
  if (!seat) {
    return { kind: 'failure', failure: NOT_FOUND };
  }
  return { kind: 'locked', seat, phase };
}
