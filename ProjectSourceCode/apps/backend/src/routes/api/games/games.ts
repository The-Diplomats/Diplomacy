import type {
  CreateGameRequest,
  DeleteGamePathParams,
  Game as GameBody,
  GameDetail,
  GameList,
  GetGameByIdPathParams,
  GetGamesQueryParams,
  JoinGameRequest,
  PostGameJoinPathParams,
  PostGameLeavePathParams,
  PostGameStartPathParams,
  ProblemDetails,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

import { decodeCursor, encodeCursor } from '../../../games/cursor.js';
import { generateInviteCode, normalizeInviteCode } from '../../../games/invite-code.js';
import { MAX_PLAYERS, minimumHumans, type StartedGame, startGame } from '../../../games/start.js';
import { type Failure, problem } from '../../../http/problem.js';
import type { Game, GameStatus } from '../../../repositories/games.js';
import { UNIQUE_VIOLATION, violatedConstraint } from '../../../repositories/postgres-errors.js';
import { db, withTransaction } from '../../../services/db.js';
import { openPhase } from '../../../services/phase-clock.js';
import { announceCancelled, removeFromGameRooms } from '../../../services/realtime.js';
import { toPlayer } from './players.js';

const DEFAULT_PAGE_SIZE = 50;
const INVITE_CODE_ATTEMPTS = 3;

const STATE_STATUSES: Readonly<
  Record<NonNullable<GetGamesQueryParams['state']>, readonly GameStatus[]>
> = {
  ongoing: ['forming', 'active'],
  ended: ['finished', 'abandoned'],
};

type Outcome<Result> = { kind: 'failure'; failure: Failure } | ({ kind: 'ok' } & Result);

// `started` is set when this request started the game, for opening its first phase's clock.
type LifecycleOutcome = Outcome<{ started: StartedGame | null }>;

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

    const outcome = await withTransaction(async (transaction): Promise<LifecycleOutcome> => {
      const game = await transaction.games.lockById(gameId);
      const codeMatches =
        inviteCode !== undefined && normalizeInviteCode(inviteCode) === game?.inviteCode;
      if (!game || (game.isPrivate && !codeMatches)) {
        return refuse(404, 'Game not found.');
      }
      if (game.status !== 'forming') {
        return refuse(409, 'This game has already started.');
      }
      const seats = await transaction.players.findByGame(gameId);
      if (seats.some((seat) => seat.userId === user.id)) {
        return refuse(409, 'You are already in this game.');
      }
      if (seats.length >= MAX_PLAYERS) {
        return refuse(409, 'This game is full.');
      }
      const seat = await transaction.players.addSeat({ gameId, userId: user.id });
      if (!seat) {
        return refuse(409, 'You are already in this game.');
      }
      // The seventh player starts the game.
      const everyone = [...seats, seat];
      const started =
        everyone.length === MAX_PLAYERS ? await startGame(transaction, game, everyone) : null;
      return { kind: 'ok', started };
    });
    if (outcome.kind === 'failure') {
      return problem(res, outcome.failure.status, outcome.failure.detail);
    }
    if (outcome.started) {
      await openPhase(outcome.started.phase, outcome.started.aiPowers);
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

    const outcome = await withTransaction(async (transaction): Promise<LifecycleOutcome> => {
      const game = await transaction.games.lockById(gameId);
      const seats = game ? await transaction.players.findByGame(gameId) : [];
      const isMember = seats.some((seat) => seat.userId === user.id);
      if (!game || !isVisible(game, isMember)) {
        return refuse(404, 'Game not found.');
      }
      if (game.createdByUserId !== user.id) {
        return refuse(403, 'Only the player who created the game can start it.');
      }
      if (game.status !== 'forming') {
        return refuse(409, 'This game has already started.');
      }
      const needed = minimumHumans(game);
      if (seats.length < needed) {
        return refuse(409, `At least ${needed} players must join before the game can start.`);
      }
      return { kind: 'ok', started: await startGame(transaction, game, seats) };
    });
    if (outcome.kind === 'failure') {
      return problem(res, outcome.failure.status, outcome.failure.detail);
    }
    if (outcome.started) {
      await openPhase(outcome.started.phase, outcome.started.aiPowers);
    }

    const game = await db.games.findById(gameId);
    if (!game) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);

gamesRouter.delete(
  '/:gameId',
  async (req: Request<DeleteGamePathParams, ProblemDetails>, res: Response<ProblemDetails>) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }

    const outcome = await withTransaction(
      async (transaction): Promise<Outcome<{ gameId: string; playerIds: string[] }>> => {
        const game = await transaction.games.lockById(req.params.gameId);
        const seats = game ? await transaction.players.findByGame(game.id) : [];
        const isMember = seats.some((seat) => seat.userId === user.id);
        if (!game || !isVisible(game, isMember)) {
          return refuse(404, 'Game not found.');
        }
        if (game.createdByUserId !== user.id) {
          return refuse(403, 'Only the player who created the game can cancel it.');
        }
        if (game.status !== 'forming') {
          return refuse(409, 'This game has already started.');
        }
        await transaction.games.delete(game.id);
        return { kind: 'ok', gameId: game.id, playerIds: seats.map((seat) => seat.id) };
      },
    );
    if (outcome.kind === 'failure') {
      return problem(res, outcome.failure.status, outcome.failure.detail);
    }
    announceCancelled(outcome.gameId, outcome.playerIds);
    return res.status(204).end();
  },
);

gamesRouter.post(
  '/:gameId/leave',
  async (req: Request<PostGameLeavePathParams, ProblemDetails>, res: Response<ProblemDetails>) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }

    const outcome = await withTransaction(
      async (transaction): Promise<Outcome<{ gameId: string; playerId: string }>> => {
        const game = await transaction.games.lockById(req.params.gameId);
        const seat = game
          ? await transaction.players.findByUserInGame({ gameId: game.id, userId: user.id })
          : null;
        if (!game || !isVisible(game, seat !== null)) {
          return refuse(404, 'Game not found.');
        }
        if (!seat) {
          return refuse(403, 'You are not in this game.');
        }
        if (game.status !== 'forming') {
          return refuse(409, 'This game has already started.');
        }
        if (game.createdByUserId === user.id) {
          return refuse(403, 'The creator cannot leave the game. Cancel it instead.');
        }
        await transaction.players.removeSeat(seat.id);
        return { kind: 'ok', gameId: game.id, playerId: seat.id };
      },
    );
    if (outcome.kind === 'failure') {
      return problem(res, outcome.failure.status, outcome.failure.detail);
    }
    removeFromGameRooms(outcome.gameId, outcome.playerId);
    return res.status(204).end();
  },
);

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

// Non-members see only public games still forming. A private game stays invisible so its existence
// isn't confirmed; a started one has nothing to offer them.
function isVisible(game: Game, isMember: boolean): boolean {
  return isMember || (!game.isPrivate && game.status === 'forming');
}

function refuse(status: Failure['status'], detail: string): Outcome<never> {
  return { kind: 'failure', failure: { status, detail } };
}
