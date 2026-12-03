import { legalOrders } from '@diplomacy/adjudicator';
import type {
  GetCurrentLegalOrdersPathParams,
  GetCurrentOrdersPathParams,
  GetCurrentPhasePathParams,
  LegalOrderList,
  Order as OrderBody,
  Phase as PhaseBody,
  ProblemDetails,
} from '@diplomacy/contracts';
import { readinessStatusFor } from '@diplomacy/queues';
import { type Request, type Response, Router } from 'express';

import { type Failure, problem } from '../../../http/problem.js';
import { db, withTransaction } from '../../../services/db.js';
import { currentSummary, NOT_FOUND, toBoardBody, toOrderBody } from './phase-body.js';

const NO_PHASE: Failure = { status: 404, detail: 'This game has no phase in progress.' };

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
    // One snapshot, so the grace end on the phase row matches the readiness rows it's shown with.
    const current = await withTransaction(
      async (transaction) => {
        const seat = await transaction.players.findByUserInGame({ gameId, userId: user.id });
        const phase = seat ? await transaction.phases.findCurrent(gameId) : null;
        return seat && phase
          ? { seat, phase, summary: await currentSummary(transaction, phase) }
          : { seat, phase: null };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    if (!current.phase) {
      return problem(res, 404, (current.seat ? NO_PHASE : NOT_FOUND).detail);
    }
    const { seat, phase, summary } = current;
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
