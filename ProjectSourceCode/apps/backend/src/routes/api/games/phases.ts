import { legalOrders, type OrderProblem, validateOrders } from '@diplomacy/adjudicator';
import type {
  DeleteCurrentReadyPathParams,
  GetCurrentLegalOrdersPathParams,
  GetCurrentOrdersPathParams,
  GetCurrentPhasePathParams,
  LegalOrderList,
  Order as OrderBody,
  OrderRejection,
  Phase as PhaseBody,
  PostCurrentReadyPathParams,
  PostCurrentSkipGracePathParams,
  ProblemDetails,
  PutCurrentOrdersPathParams,
  ReadinessStatus,
  SubmitOrdersRequest,
} from '@diplomacy/contracts';
import type { BoardState } from '@diplomacy/game-types';
import { type Request, type Response, Router } from 'express';

import {
  isGraceActive,
  readinessCounts,
  readinessStatusFor,
  type ReadinessSummary,
  summarizeReadiness,
} from '../../../games/readiness.js';
import { type Failure, problem } from '../../../http/problem.js';
import type { SavedOrder } from '../../../repositories/orders.js';
import type { Phase } from '../../../repositories/phases.js';
import type { PlayerSeat } from '../../../repositories/players.js';
import { db, type TransactionDb, withTransaction } from '../../../services/db.js';
import { broadcastReadiness } from '../../../services/realtime.js';

// Games in progress are invisible to non-members, so they get the same 404 as a missing game.
const NOT_FOUND: Failure = { status: 404, detail: 'Game not found.' };
const NO_PHASE: Failure = { status: 404, detail: 'This game has no phase in progress.' };
const LOCKED: Failure = { status: 403, detail: 'Your seat is locked for missing phases.' };
const NOTHING_TO_DO: Failure = { status: 409, detail: 'You have nothing to do this phase.' };

type OrdersOutcome =
  | { kind: 'failure'; failure: Failure }
  | { kind: 'rejected'; problems: OrderProblem[] }
  // `withdrawn` holds the counts after the save un-readied the caller, or null if they weren't ready.
  | { kind: 'saved'; saved: SavedOrder[]; withdrawn: ReadinessSummary | null };

type ReadinessOutcome =
  | { kind: 'failure'; failure: Failure }
  | { kind: 'changed'; seat: PlayerSeat; after: ReadinessSummary };

export const phasesRouter = Router();

phasesRouter.get(
  '/:gameId/phases/current',
  async (
    req: Request<GetCurrentPhasePathParams, PhaseBody | ProblemDetails>,
    res: Response<PhaseBody | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const seat = await db.players.findByUserInGame({ gameId, userId: user.id });
    const phase = seat ? await db.phases.findCurrent(gameId) : null;
    if (!seat || !phase) {
      return problem(res, 404, (seat ? NO_PHASE : NOT_FOUND).detail);
    }
    const summary = await currentSummary(db, phase);
    return res.json({
      id: phase.id,
      gameId: phase.gameId,
      phaseType: phase.phaseType,
      deadlineAt: phase.deadlineAt.toISOString(),
      resolvedAt: null,
      boardState: toBoardBody(phase.boardState),
      readiness: readinessStatusFor(summary, seat.id),
    });
  },
);

phasesRouter.get(
  '/:gameId/phases/current/orders',
  async (
    req: Request<GetCurrentOrdersPathParams, OrderBody[] | ProblemDetails>,
    res: Response<OrderBody[] | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const seat = await db.players.findByUserInGame({ gameId, userId: user.id });
    const phase = seat ? await db.phases.findCurrent(gameId) : null;
    if (!seat || !phase) {
      return problem(res, 404, (seat ? NO_PHASE : NOT_FOUND).detail);
    }
    const saved = await db.orders.listForPlayer({ phaseId: phase.id, playerId: seat.id });
    return res.json(saved.map(toOrderBody));
  },
);

phasesRouter.put(
  '/:gameId/phases/current/orders',
  async (
    req: Request<
      PutCurrentOrdersPathParams,
      OrderBody[] | OrderRejection | ProblemDetails,
      SubmitOrdersRequest
    >,
    res: Response<OrderBody[] | OrderRejection | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const submitted = req.body.orders;

    const outcome = await withTransaction(async (transaction): Promise<OrdersOutcome> => {
      const seat = await transaction.players.findByUserInGame({ gameId, userId: user.id });
      const phase = seat ? await transaction.phases.lockCurrent(gameId) : null;
      if (!seat || !phase) {
        return { kind: 'failure', failure: seat ? NO_PHASE : NOT_FOUND };
      }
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
      const rows = await transaction.phaseReadiness.listByPhase(phase.id);
      const wasReady = rows.some((row) => row.playerId === seat.id && row.isReady);
      if (!wasReady) {
        return { kind: 'saved', saved, withdrawn: null };
      }
      await withdrawReady(transaction, { gameId, phaseId: phase.id, playerId: seat.id });
      return { kind: 'saved', saved, withdrawn: await currentSummary(transaction, phase) };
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
    return res.json(outcome.saved.map(toOrderBody));
  },
);

phasesRouter.get(
  '/:gameId/phases/current/legal-orders',
  async (
    req: Request<GetCurrentLegalOrdersPathParams, LegalOrderList | ProblemDetails>,
    res: Response<LegalOrderList | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const seat = await db.players.findByUserInGame({ gameId, userId: user.id });
    const phase = seat ? await db.phases.findCurrent(gameId) : null;
    if (!seat || !phase) {
      return problem(res, 404, (seat ? NO_PHASE : NOT_FOUND).detail);
    }
    const canAct = !seat.locked && seat.power !== null;
    return res.json({
      orders: canAct && seat.power ? legalOrders(phase.boardState, seat.power) : [],
    });
  },
);

phasesRouter.post(
  '/:gameId/phases/current/ready',
  async (
    req: Request<PostCurrentReadyPathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      req.params.gameId,
      user.id,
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

phasesRouter.delete(
  '/:gameId/phases/current/ready',
  async (
    req: Request<DeleteCurrentReadyPathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      req.params.gameId,
      user.id,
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

phasesRouter.post(
  '/:gameId/phases/current/skip-grace',
  async (
    req: Request<PostCurrentSkipGracePathParams, ReadinessStatus | ProblemDetails>,
    res: Response<ReadinessStatus | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    return changeReadiness(
      res,
      req.params.gameId,
      user.id,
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
 * Locks the current phase, applies `change`, and after the commit sends the caller their new
 * readiness and everyone in the game the new counts.
 */
async function changeReadiness(
  res: Response<ReadinessStatus | ProblemDetails>,
  gameId: string,
  userId: string,
  event: 'ready:changed' | 'skip-grace:changed',
  change: (
    transaction: TransactionDb,
    current: { seat: PlayerSeat; summary: ReadinessSummary },
  ) => Promise<Failure | null>,
) {
  const outcome = await withTransaction(async (transaction): Promise<ReadinessOutcome> => {
    const seat = await transaction.players.findByUserInGame({ gameId, userId });
    const phase = seat ? await transaction.phases.lockCurrent(gameId) : null;
    if (!seat || !phase) {
      return { kind: 'failure', failure: seat ? NO_PHASE : NOT_FOUND };
    }
    const failure = await change(transaction, {
      seat,
      summary: await currentSummary(transaction, phase),
    });
    if (failure) {
      return { kind: 'failure', failure };
    }
    // Counted under the phase lock, so the broadcast is exactly the state this change produced.
    return { kind: 'changed', seat, after: await currentSummary(transaction, phase) };
  });
  if (outcome.kind === 'failure') {
    return problem(res, outcome.failure.status, outcome.failure.detail);
  }
  broadcastReadiness(event, readinessCounts(outcome.after));
  return res.json(readinessStatusFor(outcome.after, outcome.seat.id));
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

async function currentSummary(
  repositories: Pick<TransactionDb, 'players' | 'phaseReadiness'>,
  phase: Phase,
): Promise<ReadinessSummary> {
  return summarizeReadiness(
    phase,
    await repositories.players.findByGame(phase.gameId),
    await repositories.phaseReadiness.listByPhase(phase.id),
  );
}

function toOrderBody(saved: SavedOrder): OrderBody {
  return { id: saved.id, order: saved.order, result: saved.result };
}

// The domain board uses read-only arrays; the response type wants its own copies.
function toBoardBody(board: BoardState): PhaseBody['boardState'] {
  return {
    ...board,
    units: [...board.units],
    dislodged: [...board.dislodged],
    standoffs: [...board.standoffs],
  };
}
