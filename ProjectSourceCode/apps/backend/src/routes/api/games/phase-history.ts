import type {
  GetGamePhasesPathParams,
  GetGamePhasesQueryParams,
  GetResolvedPhasePathParams,
  PhaseHistoryList,
  ProblemDetails,
  ResolvedPhase,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

import { decodeCursor, encodeCursor } from '../../../games/cursor.js';
import { problem } from '../../../http/problem.js';
import { db } from '../../../services/db.js';
import { NOT_FOUND, toBoardBody } from './phase-body.js';

const DEFAULT_PAGE_SIZE = 50;

export const phaseHistoryRouter = Router();

phaseHistoryRouter.get(
  '/:gameId/phases',
  async (
    req: Request<
      GetGamePhasesPathParams,
      PhaseHistoryList | ProblemDetails,
      unknown,
      GetGamePhasesQueryParams
    >,
    res: Response<PhaseHistoryList | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const limit = Number(req.query.limit ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE;
    const after = req.query.cursor === undefined ? undefined : decodeCursor(req.query.cursor);
    if (after === null) {
      return problem(res, 400, 'Cursor must be the nextCursor of a previous page.');
    }
    const seat = await db.players.findByUserInGame({ gameId, userId: user.id });
    if (!seat) {
      return problem(res, NOT_FOUND.status, NOT_FOUND.detail);
    }

    // One extra row tells us whether another page follows.
    const rows = await db.phases.listResolved(gameId, { limit: limit + 1, after });
    const listed = rows.slice(0, limit);
    const last = listed.at(-1);
    return res.json({
      phases: listed.flatMap(({ phase: { id, year, season, phaseType, resolvedAt } }) =>
        resolvedAt ? [{ id, year, season, phaseType, resolvedAt: resolvedAt.toISOString() }] : [],
      ),
      nextCursor: rows.length > limit && last ? encodeCursor(last.position) : null,
    });
  },
);

phaseHistoryRouter.get(
  '/:gameId/phases/:phaseId',
  async (
    req: Request<GetResolvedPhasePathParams, ResolvedPhase | ProblemDetails>,
    res: Response<ResolvedPhase | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId, phaseId } = req.params;
    const seat = await db.players.findByUserInGame({ gameId, userId: user.id });
    const phase = seat ? await db.phases.findInGame({ gameId, phaseId }) : null;
    if (!phase) {
      return problem(res, NOT_FOUND.status, seat ? 'Phase not found.' : NOT_FOUND.detail);
    }
    if (!phase.resolvedAt) {
      return problem(
        res,
        409,
        "This phase hasn't resolved yet; its orders stay hidden until then.",
      );
    }
    const [seats, saved] = await Promise.all([
      db.players.findByGame(gameId),
      db.orders.listForPhase(phase.id),
    ]);
    const powerOf = new Map(seats.map((player) => [player.id, player.power]));
    return res.json({
      id: phase.id,
      gameId: phase.gameId,
      phaseType: phase.phaseType,
      resolvedAt: phase.resolvedAt.toISOString(),
      boardState: toBoardBody(phase.boardState),
      orders: saved.flatMap(({ playerId, order, result }) => {
        const power = powerOf.get(playerId);
        return power ? [{ power, order, result }] : [];
      }),
    });
  },
);
