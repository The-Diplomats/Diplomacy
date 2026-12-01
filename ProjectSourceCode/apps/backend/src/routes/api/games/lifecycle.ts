import type {
  DeleteGamePathParams,
  GameDetail,
  JoinByCodeRequest,
  JoinGameRequest,
  PostGameJoinPathParams,
  PostGameLeavePathParams,
  PostGameStartPathParams,
  ProblemDetails,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

import { normalizeInviteCode } from '../../../games/invite-code.js';
import { MAX_PLAYERS, minimumHumans, type StartedGame, startGame } from '../../../games/start.js';
import { type Failure, problem } from '../../../http/problem.js';
import { inviteCodeRateLimit } from '../../../middleware/game-rate-limits.js';
import type { Game } from '../../../repositories/games.js';
import { db, type TransactionDb, withTransaction } from '../../../services/db.js';
import { openPhase } from '../../../services/phase-clock.js';
import {
  announceCancelled,
  announcePlayersChanged,
  announceStarted,
  removeFromGameRooms,
} from '../../../services/realtime.js';
import { gameDetail, isVisible } from './game-body.js';

type Outcome<Result> = { kind: 'failure'; failure: Failure } | ({ kind: 'ok' } & Result);

// `started` is set when this request started the game, for opening its first phase's clock.
type StartOutcome = Outcome<{ started: StartedGame | null }>;

// `seated` is false when the caller already held a seat, so the roster didn't change.
type JoinOutcome = Outcome<{ gameId: string; seated: boolean; started: StartedGame | null }>;

export const lifecycleRouter = Router();

lifecycleRouter.post(
  '/join',
  inviteCodeRateLimit,
  async (
    req: Request<Record<string, never>, GameDetail | ProblemDetails, JoinByCodeRequest>,
    res: Response<GameDetail | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return problem(res, 401, 'Not logged in.');
    }
    const inviteCode = normalizeInviteCode(req.body.inviteCode);

    const outcome = await withTransaction(async (transaction): Promise<JoinOutcome> => {
      const game = inviteCode ? await transaction.games.lockByInviteCode(inviteCode) : null;
      if (!game) {
        return refuse(404, 'No game has that invite code.');
      }
      return takeSeat(transaction, game, user.id);
    });
    return respondToJoin(res, outcome, user.id);
  },
);

lifecycleRouter.post(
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

    const outcome = await withTransaction(async (transaction): Promise<JoinOutcome> => {
      const game = await transaction.games.lockById(gameId);
      const codeMatches =
        inviteCode !== undefined && normalizeInviteCode(inviteCode) === game?.inviteCode;
      if (!game || (game.isPrivate && !codeMatches)) {
        return refuse(404, 'Game not found.');
      }
      const joined = await takeSeat(transaction, game, user.id);
      return joined.kind === 'ok' && !joined.seated
        ? refuse(409, 'You are already in this game.')
        : joined;
    });
    return respondToJoin(res, outcome, user.id);
  },
);

lifecycleRouter.post(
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

    const outcome = await withTransaction(async (transaction): Promise<StartOutcome> => {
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
      announceStarted(gameId);
    }

    const game = await db.games.findById(gameId);
    if (!game) {
      return problem(res, 404, 'Game not found.');
    }
    return res.json(await gameDetail(game, user.id));
  },
);

lifecycleRouter.delete(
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

lifecycleRouter.post(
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
    announcePlayersChanged(outcome.gameId);
    return res.status(204).end();
  },
);

// Seats the user in a game locked by this transaction; the seventh seat starts the game. A user
// who already holds a seat, even in a started game, comes back with `seated: false`.
async function takeSeat(
  transaction: TransactionDb,
  game: Game,
  userId: string,
): Promise<JoinOutcome> {
  const seats = await transaction.players.findByGame(game.id);
  if (seats.some((seat) => seat.userId === userId)) {
    return { kind: 'ok', gameId: game.id, seated: false, started: null };
  }
  if (game.status !== 'forming') {
    return refuse(409, 'This game has already started.');
  }
  if (seats.length >= MAX_PLAYERS) {
    return refuse(409, 'This game is full.');
  }
  const seat = await transaction.players.addSeat({ gameId: game.id, userId });
  if (!seat) {
    return refuse(409, 'You are already in this game.');
  }
  const everyone = [...seats, seat];
  const started =
    everyone.length === MAX_PLAYERS ? await startGame(transaction, game, everyone) : null;
  return { kind: 'ok', gameId: game.id, seated: true, started };
}

// Runs after the join's transaction commits, so the clock and the events only see saved state.
async function respondToJoin(
  res: Response<GameDetail | ProblemDetails>,
  outcome: JoinOutcome,
  userId: string,
) {
  if (outcome.kind === 'failure') {
    return problem(res, outcome.failure.status, outcome.failure.detail);
  }
  if (outcome.started) {
    await openPhase(outcome.started.phase, outcome.started.aiPowers);
    announceStarted(outcome.gameId);
  } else if (outcome.seated) {
    announcePlayersChanged(outcome.gameId);
  }

  const game = await db.games.findById(outcome.gameId);
  if (!game) {
    return problem(res, 404, 'Game not found.');
  }
  return res.json(await gameDetail(game, userId));
}

function refuse(status: Failure['status'], detail: string): Outcome<never> {
  return { kind: 'failure', failure: { status, detail } };
}
