import type {
  CreateGameRequest,
  Game as GameBody,
  GameDetail,
  GameList,
  GetGameByIdPathParams,
  GetGamesQueryParams,
  JoinGameRequest,
  PostGameJoinPathParams,
  PostGameStartPathParams,
  ProblemDetails,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

import { decodeCursor, encodeCursor } from '../../../games/cursor.js';
import { generateInviteCode, normalizeInviteCode } from '../../../games/invite-code.js';
import { MAX_PLAYERS, minimumHumans, startGame } from '../../../games/start.js';
import type { Game } from '../../../repositories/games.js';
import { db, withTransaction } from '../../../services/db.js';
import { toPlayer } from './players.js';

const DEFAULT_PAGE_SIZE = 50;
const INVITE_CODE_ATTEMPTS = 3;

const TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
};

interface Failure {
  readonly status: 400 | 403 | 404 | 409;
  readonly detail: string;
}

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
    const { scope = 'mine', cursor } = req.query;
    const limit = Number(req.query.limit ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE;
    const after = cursor === undefined ? undefined : decodeCursor(cursor);
    if (after === null) {
      return problem(res, 400, 'Cursor must be the nextCursor of a previous page.');
    }

    // One extra row tells us whether another page follows.
    const page = { limit: limit + 1, after };
    const rows =
      scope === 'open' ? await db.games.listOpen(page) : await db.games.listForUser(user.id, page);
    const listed = rows.slice(0, limit);
    const counts = await db.games.countPlayers(listed.map(({ game }) => game.id));
    const last = listed.at(-1);

    return res.json({
      games: listed.map(({ game }) => toGame(game, counts.get(game.id) ?? 0, scope === 'mine')),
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
        return res.status(201).json(toGame(game, 1, true));
      } catch (error) {
        if (!isUniqueViolation(error, 'games_invite_code_idx')) {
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
    // Non-members see only public games still forming, to decide whether to join. A private game
    // stays invisible so its existence isn't confirmed; a started one has nothing to offer them.
    if (!game || (!seat && (game.isPrivate || game.status !== 'forming'))) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);

gamesRouter.post(
  '/:gameId/join',
  async (
    req: Request<PostGameJoinPathParams, GameDetail | ProblemDetails, JoinGameRequest>,
    res: Response<GameDetail | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;
    const inviteCode = req.body.inviteCode;

    const failure = await withTransaction(async (transaction): Promise<Failure | null> => {
      const game = await transaction.games.lockById(gameId);
      const codeMatches =
        inviteCode !== undefined && normalizeInviteCode(inviteCode) === game?.inviteCode;
      if (!game || (game.isPrivate && !codeMatches)) {
        return { status: 404, detail: 'Game not found.' };
      }
      if (game.status !== 'forming') {
        return { status: 409, detail: 'This game has already started.' };
      }
      const seats = await transaction.players.findByGame(gameId);
      if (seats.some((seat) => seat.userId === user.id)) {
        return { status: 409, detail: 'You are already in this game.' };
      }
      if (seats.length >= MAX_PLAYERS) {
        return { status: 409, detail: 'This game is full.' };
      }
      const seat = await transaction.players.addSeat({ gameId, userId: user.id });
      if (!seat) {
        return { status: 409, detail: 'You are already in this game.' };
      }
      // The seventh player starts the game.
      const everyone = [...seats, seat];
      if (everyone.length === MAX_PLAYERS) {
        await startGame(transaction, game, everyone);
      }
      return null;
    });
    if (failure) {
      return problem(res, failure.status, failure.detail);
    }

    const game = await db.games.findById(gameId);
    if (!game) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);

gamesRouter.post(
  '/:gameId/start',
  async (
    req: Request<PostGameStartPathParams, GameDetail | ProblemDetails>,
    res: Response<GameDetail | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const { gameId } = req.params;

    const failure = await withTransaction(async (transaction): Promise<Failure | null> => {
      const game = await transaction.games.lockById(gameId);
      const seats = game ? await transaction.players.findByGame(gameId) : [];
      const isMember = seats.some((seat) => seat.userId === user.id);
      if (!game || (game.isPrivate && !isMember)) {
        return { status: 404, detail: 'Game not found.' };
      }
      if (game.createdByUserId !== user.id) {
        return { status: 403, detail: 'Only the player who created the game can start it.' };
      }
      if (game.status !== 'forming') {
        return { status: 409, detail: 'This game has already started.' };
      }
      const needed = minimumHumans(game);
      if (seats.length < needed) {
        return {
          status: 409,
          detail: `At least ${needed} players must join before the game can start.`,
        };
      }
      await startGame(transaction, game, seats);
      return null;
    });
    if (failure) {
      return problem(res, failure.status, failure.detail);
    }

    const game = await db.games.findById(gameId);
    if (!game) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);

function problem<Body>(res: Response<Body | ProblemDetails>, status: number, detail: string) {
  return res
    .status(status)
    .json({ type: 'about:blank', title: TITLES[status] ?? 'Error', status, detail });
}

function toGame(game: Game, playerCount: number, isMember: boolean): GameBody {
  return {
    id: game.id,
    name: game.name,
    status: game.status,
    createdByUserId: game.createdByUserId,
    playerCount,
    maxPlayers: MAX_PLAYERS,
    createdAt: game.createdAt.toISOString(),
    private: game.isPrivate,
    // Only seated players may share a private game's code.
    ...(isMember && game.inviteCode ? { inviteCode: game.inviteCode } : {}),
  };
}

async function gameDetail(game: Game, viewerId: string): Promise<GameDetail> {
  const seats = await db.players.listWithUsernamesByGame(game.id);
  const isMember = seats.some((seat) => seat.userId === viewerId);
  return { game: toGame(game, seats.length, isMember), players: seats.map(toPlayer) };
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  for (let current = error; typeof current === 'object' && current !== null;) {
    if ('code' in current && current.code === '23505') {
      return 'constraint' in current && current.constraint === constraint;
    }
    current = 'cause' in current ? current.cause : null;
  }
  return false;
}
