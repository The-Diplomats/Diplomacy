import type {
  CreateGameRequest,
  Game as GameBody,
  GameDetail,
  GameList,
  GetGameByIdPathParams,
  GetGamesQueryParams,
  ProblemDetails,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

import { decodeCursor, encodeCursor } from '../../../games/cursor.js';
import { generateInviteCode } from '../../../games/invite-code.js';
import { problem } from '../../../http/problem.js';
import type { GameStatus } from '../../../repositories/games.js';
import type { Phase } from '../../../repositories/phases.js';
import { UNIQUE_VIOLATION, violatedConstraint } from '../../../repositories/postgres-errors.js';
import { db, withTransaction } from '../../../services/db.js';
import { gameDetail, isVisible, toGame } from './game-body.js';

const DEFAULT_PAGE_SIZE = 50;
const INVITE_CODE_ATTEMPTS = 3;

const STATE_STATUSES: Readonly<
  Record<NonNullable<GetGamesQueryParams['state']>, readonly GameStatus[]>
> = {
  ongoing: ['forming', 'active'],
  ended: ['finished', 'abandoned'],
};

export const gamesRouter = Router();

gamesRouter.get(
  '/',
  async (
    req: Request<Record<string, never>, GameList | ProblemDetails, unknown, GetGamesQueryParams>,
    res: Response<GameList | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { scope = 'mine', state = 'ongoing', cursor } = req.query;
    const limit = Number(req.query.limit ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE;
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    if (after === null) {
      return problem(res, 400, 'Cursor must be the nextCursor of a previous page.');
    }

    // One extra row tells us whether another page follows.
    const page = { limit: limit + 1, after };
    const statuses = STATE_STATUSES[state];
    const rows =
      scope === 'open'
        ? await db.games.listOpen(user.id, statuses, page)
        : await db.games.listForUser(user.id, statuses, page);
    const listed = rows.slice(0, limit);
    const ids = listed.map(({ game }) => game.id);
    // The open list holds only forming games, which have no phase yet.
    const [counts, currentPhases] = await Promise.all([
      db.games.countPlayers(ids),
      scope === 'mine' ? db.phases.findCurrentForGames(ids) : new Map<string, Phase>(),
    ]);
    const last = listed.at(-1);

    return res.json({
      games: listed.map(({ game }) =>
        toGame(
          game,
          counts.get(game.id) ?? 0,
          scope === 'mine',
          currentPhases.get(game.id) ?? null,
        ),
      ),
      nextCursor: rows.length > limit && last ? encodeCursor(last.position) : null,
    });
  },
);

gamesRouter.post(
  '/',
  async (
    req: Request<Record<string, never>, GameBody | ProblemDetails, CreateGameRequest>,
    res: Response<GameBody | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const name = req.body.name.trim();
    if (name.length === 0) {
      return problem(res, 400, 'Game name cannot be blank.');
    }
    // Postgres text can't store a NUL character; without this check the insert fails with a 500.
    if (name.includes('\u0000')) {
      return problem(res, 400, 'Game name contains an invalid character.');
    }
    const isPrivate = req.body.private === true;

    // Retries only an invite-code collision, drawing a fresh code each time; a collision needs
    // ~10^11 codes in use to be likely.
    for (let attempt = 1; attempt <= INVITE_CODE_ATTEMPTS; attempt += 1) {
      try {
        const game = await withTransaction(async (transaction) => {
          const created = await transaction.games.create({
            name,
            createdByUserId: user.id,
            isPrivate,
            inviteCode: isPrivate ? generateInviteCode() : null,
          });
          await transaction.players.addSeat({ gameId: created.id, userId: user.id });
          return created;
        });
        return res.status(201).json(toGame(game, 1, true, null));
      } catch (error) {
        if (violatedConstraint(error, UNIQUE_VIOLATION) !== 'games_invite_code_idx') {
          throw error;
        }
      }
    }
    throw new Error(`No unique invite code after ${INVITE_CODE_ATTEMPTS} attempts`);
  },
);

gamesRouter.get(
  '/:gameId',
  async (
    req: Request<GetGameByIdPathParams, GameDetail | ProblemDetails>,
    res: Response<GameDetail | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const game = await db.games.findById(req.params.gameId);
    const seat = game
      ? await db.players.findByUserInGame({ gameId: game.id, userId: user.id })
      : null;
    if (!game || !isVisible(game, seat !== null)) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);
