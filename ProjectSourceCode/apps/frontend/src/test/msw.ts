import type { Game, GameDetail, Phase, Player, User } from '@diplomacy/contracts';
import { http, HttpResponse } from 'msw';
import { setupWorker } from 'msw/browser';

import { openingBoard } from '../../mocks/opening-board';

/** Starts with no handlers; each test adds the responses it needs with `worker.use`. */
export const worker = setupWorker();

export const testUser: User = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'tester@example.com',
  username: 'tester',
};

export function signedIn(user: User = testUser) {
  return http.get('/api/auth/me', () => HttpResponse.json(user));
}

export function problemResponse(status: number, detail: string) {
  return HttpResponse.json({ type: 'about:blank', title: 'Error', status, detail }, { status });
}

/** A game's detail as the server sends it; `finalBoard` is null unless the game has ended. */
export function makeDetail(
  detail: Omit<GameDetail, 'finalBoard'> & Partial<Pick<GameDetail, 'finalBoard'>>,
): GameDetail {
  return { finalBoard: null, ...detail };
}

export function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    username: 'someone',
    power: null,
    isAi: false,
    afkCounter: 0,
    locked: false,
    ...overrides,
  };
}

export function makeGame(overrides: Partial<Game> = {}): Game {
  return {
    id: crypto.randomUUID(),
    name: 'Test game',
    status: 'forming',
    createdByUserId: testUser.id,
    playerCount: 1,
    maxPlayers: 7,
    minPlayers: 3,
    createdAt: '2026-12-01T12:00:00.000Z',
    private: false,
    currentPhase: null,
    ...overrides,
  };
}

/** The opening phase of a game. */
export function makePhase(overrides: Partial<Phase> = {}): Phase {
  return {
    id: crypto.randomUUID(),
    gameId: crypto.randomUUID(),
    phaseType: 'movement',
    deadlineAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    resolvedAt: null,
    boardState: openingBoard(),
    readiness: {
      affected: true,
      ready: false,
      readyCount: 0,
      affectedCount: 7,
      graceActive: false,
      skipGraceVotes: 0,
      graceEndsAt: null,
    },
    ...overrides,
  };
}
