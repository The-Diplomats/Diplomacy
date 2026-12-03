import type {
  CreateGameRequest,
  Game,
  GameDetail,
  GameList,
  JoinByCodeRequest,
  Phase,
  Player,
  Power,
  ReadinessStatus,
} from '@diplomacy/contracts';
import { http, HttpResponse } from 'msw';

import { openingBoard } from '../opening-board';
import { currentMockUser } from './auth';
import { problem } from './problem';

interface MockGame {
  game: Omit<Game, 'playerCount' | 'inviteCode'>;
  inviteCode: string | null;
  players: Player[];
}

const MAX_PLAYERS = 7;
const MIN_PLAYERS = 3;
const DAY = 86_400_000;
const POWERS: Power[] = ['england', 'france', 'germany', 'austria', 'italy', 'russia', 'turkey'];

/** Type this code into the lobby (or open /join/TREATY22) to try joining a private game. */
const DEMO_INVITE_CODE = 'TREATY22';

// Who has readied in each mock game's phase.
const readyByGame = new Map<string, Set<string>>();

const games: MockGame[] = [
  seedGame('Novice Ladder #12', ['ashwin', 'mira', 'tomas'], null),
  seedGame('Friday Night Dip', ['lena', 'kofi', 'ana', 'jun', 'priya'], null),
  seedGame('Invite Only Table', ['sam'], DEMO_INVITE_CODE),
];

export const gamesHandlers = [
  http.get('/api/games', ({ request }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const params = new URL(request.url).searchParams;
    const scope = params.get('scope') ?? 'mine';
    const statuses =
      params.get('state') === 'ended' ? ['finished', 'abandoned'] : ['forming', 'active'];
    const limit = Number(params.get('limit') ?? 50);
    const offset = Number(params.get('cursor') ?? 0);

    const matching = games.filter(
      (entry) =>
        statuses.includes(entry.game.status) &&
        (scope === 'open'
          ? entry.game.status === 'forming' && !entry.game.private && !isSeated(entry, user.id)
          : isSeated(entry, user.id)),
    );
    const body: GameList = {
      games: matching.slice(offset, offset + limit).map((entry) => toGame(entry, user.id)),
      nextCursor: offset + limit < matching.length ? String(offset + limit) : null,
    };
    return HttpResponse.json(body);
  }),

  http.post('/api/games', async ({ request }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const { name, private: isPrivate = false } = (await request.json()) as CreateGameRequest;
    if (name.trim() === '') {
      return problem(400, 'Bad Request', 'Game name cannot be blank.');
    }
    const entry: MockGame = {
      game: {
        id: crypto.randomUUID(),
        name: name.trim(),
        status: 'forming',
        createdByUserId: user.id,
        maxPlayers: MAX_PLAYERS,
        minPlayers: MIN_PLAYERS,
        createdAt: new Date().toISOString(),
        private: isPrivate,
        currentPhase: null,
      },
      inviteCode: isPrivate ? randomCode() : null,
      players: [seat(user.id, user.username)],
    };
    games.unshift(entry);
    return HttpResponse.json(toGame(entry, user.id), { status: 201 });
  }),

  http.post('/api/games/join', async ({ request }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const { inviteCode } = (await request.json()) as JoinByCodeRequest;
    const code = inviteCode.replace(/\s+/g, '').toUpperCase();
    const entry = games.find((candidate) => candidate.inviteCode === code);
    if (!entry) {
      return problem(404, 'Not Found', 'No game has that invite code.');
    }
    return takeSeat(entry, user.id, user.username);
  }),

  http.get('/api/games/:gameId', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const entry = games.find((candidate) => candidate.game.id === params.gameId);
    // Like the backend: non-members see only public games still forming.
    const visible =
      entry &&
      (isSeated(entry, user.id) || (!entry.game.private && entry.game.status === 'forming'));
    if (!entry || !visible) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    return HttpResponse.json(toDetail(entry, user.id));
  }),

  http.get('/api/games/:gameId/phases/current', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const entry = games.find((candidate) => candidate.game.id === params.gameId);
    if (!entry || !isSeated(entry, user.id)) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    if (!entry.game.currentPhase) {
      return problem(404, 'Not Found', 'This game has no phase in progress.');
    }
    return HttpResponse.json(openingPhase(entry, entry.game.currentPhase.deadlineAt, user.id));
  }),

  // The other six seats never ready in the mocks, so grace never starts and there's nothing to skip.
  http.post('/api/games/:gameId/phases/:phaseId/ready', ({ params }) =>
    changeReady(String(params.gameId), true),
  ),
  http.delete('/api/games/:gameId/phases/:phaseId/ready', ({ params }) =>
    changeReady(String(params.gameId), false),
  ),

  // Mock games never resolve a phase, so they have no history.
  http.get('/api/games/:gameId/phases', () => HttpResponse.json({ phases: [], nextCursor: null })),

  // Legal orders need the adjudicator, which the mocks don't have, so mock games offer none.
  http.get('/api/games/:gameId/phases/current/orders', () => HttpResponse.json([])),
  http.get('/api/games/:gameId/phases/current/legal-orders', () =>
    HttpResponse.json({ orders: [] }),
  ),

  http.post('/api/games/:gameId/join', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const entry = games.find((candidate) => candidate.game.id === params.gameId);
    if (!entry || entry.game.private) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    if (isSeated(entry, user.id)) {
      return problem(409, 'Conflict', 'You are already in this game.');
    }
    return takeSeat(entry, user.id, user.username);
  }),

  http.post('/api/games/:gameId/start', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const entry = games.find((candidate) => candidate.game.id === params.gameId);
    if (!entry || !isSeated(entry, user.id)) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    if (entry.game.createdByUserId !== user.id) {
      return problem(403, 'Forbidden', 'Only the player who created the game can start it.');
    }
    if (entry.game.status !== 'forming') {
      return problem(409, 'Conflict', 'This game has already started.');
    }
    if (entry.players.length < MIN_PLAYERS) {
      return problem(
        409,
        'Conflict',
        `At least ${MIN_PLAYERS} players must join before the game can start.`,
      );
    }
    start(entry);
    return HttpResponse.json(toDetail(entry, user.id));
  }),

  http.post('/api/games/:gameId/leave', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const entry = games.find((candidate) => candidate.game.id === params.gameId);
    if (!entry || !isSeated(entry, user.id)) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    if (entry.game.status !== 'forming') {
      return problem(409, 'Conflict', 'This game has already started.');
    }
    if (entry.game.createdByUserId === user.id) {
      return problem(403, 'Forbidden', 'The creator cannot leave the game. Cancel it instead.');
    }
    entry.players = entry.players.filter((player) => player.userId !== user.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete('/api/games/:gameId', ({ params }) => {
    const user = currentMockUser();
    if (!user) {
      return problem(401, 'Unauthorized', 'Not logged in.');
    }
    const index = games.findIndex((candidate) => candidate.game.id === params.gameId);
    const entry = games[index];
    if (!entry || !isSeated(entry, user.id)) {
      return problem(404, 'Not Found', 'Game not found.');
    }
    if (entry.game.createdByUserId !== user.id) {
      return problem(403, 'Forbidden', 'Only the player who created the game can cancel it.');
    }
    if (entry.game.status !== 'forming') {
      return problem(409, 'Conflict', 'This game has already started.');
    }
    games.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),
];

function takeSeat(entry: MockGame, userId: string, username: string) {
  if (isSeated(entry, userId)) {
    return HttpResponse.json(toDetail(entry, userId));
  }
  if (entry.game.status !== 'forming') {
    return problem(409, 'Conflict', 'This game has already started.');
  }
  entry.players.push(seat(userId, username));
  if (entry.players.length === MAX_PLAYERS) {
    start(entry);
  }
  return HttpResponse.json(toDetail(entry, userId));
}

function start(entry: MockGame): void {
  while (entry.players.length < MAX_PLAYERS) {
    entry.players.push(aiSeat());
  }
  entry.players.forEach((player, index) => {
    player.power = POWERS[index] ?? null;
  });
  entry.game.status = 'active';
  entry.game.currentPhase = {
    id: crypto.randomUUID(),
    year: 1901,
    season: 'spring',
    phaseType: 'movement',
    deadlineAt: new Date(Date.now() + DAY).toISOString(),
  };
}

// Mock games never resolve a phase, so they stay on the opening board.
function openingPhase(entry: MockGame, deadlineAt: string, viewerId: string): Phase {
  return {
    id: entry.game.currentPhase?.id ?? crypto.randomUUID(),
    gameId: entry.game.id,
    phaseType: 'movement',
    deadlineAt,
    resolvedAt: null,
    boardState: openingBoard(),
    readiness: readiness(entry.game.id, viewerId),
  };
}

function changeReady(gameId: string, ready: boolean) {
  const user = currentMockUser();
  const entry = games.find((candidate) => candidate.game.id === gameId);
  if (!user || !entry || !isSeated(entry, user.id)) {
    return problem(404, 'Not Found', 'Game not found.');
  }
  const readyUsers = readyByGame.get(gameId) ?? new Set<string>();
  if (ready) {
    readyUsers.add(user.id);
  } else {
    readyUsers.delete(user.id);
  }
  readyByGame.set(gameId, readyUsers);
  return HttpResponse.json(readiness(gameId, user.id));
}

function readiness(gameId: string, viewerId: string): ReadinessStatus {
  const readyUsers = readyByGame.get(gameId);
  return {
    affected: true,
    ready: readyUsers?.has(viewerId) ?? false,
    readyCount: readyUsers?.size ?? 0,
    affectedCount: MAX_PLAYERS,
    graceActive: false,
    skipGraceVotes: 0,
    graceEndsAt: null,
  };
}

function toGame(entry: MockGame, viewerId: string): Game {
  return {
    ...entry.game,
    playerCount: entry.players.length,
    ...(entry.inviteCode && isSeated(entry, viewerId) ? { inviteCode: entry.inviteCode } : {}),
  };
}

function toDetail(entry: MockGame, viewerId: string): GameDetail {
  // Mock games never end, so there's never a final board.
  return { game: toGame(entry, viewerId), players: entry.players, finalBoard: null };
}

function isSeated(entry: MockGame, userId: string): boolean {
  return entry.players.some((player) => player.userId === userId);
}

function aiSeat(): Player {
  return {
    id: crypto.randomUUID(),
    userId: null,
    username: null,
    power: null,
    isAi: true,
    afkCounter: 0,
    locked: false,
  };
}

function seat(userId: string, username: string): Player {
  return {
    id: crypto.randomUUID(),
    userId,
    username,
    power: null,
    isAi: false,
    afkCounter: 0,
    locked: false,
  };
}

function seedGame(name: string, usernames: string[], inviteCode: string | null): MockGame {
  const players = usernames.map((username) => seat(crypto.randomUUID(), username));
  return {
    game: {
      id: crypto.randomUUID(),
      name,
      status: 'forming',
      createdByUserId: players[0]?.userId ?? null,
      maxPlayers: MAX_PLAYERS,
      minPlayers: MIN_PLAYERS,
      createdAt: new Date().toISOString(),
      private: inviteCode !== null,
      currentPhase: null,
    },
    inviteCode,
    players,
  };
}

function randomCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  return Array.from(
    { length: 8 },
    () => alphabet[Math.floor(Math.random() * alphabet.length)],
  ).join('');
}
