import type { Message, OrderResult, Phase, Power } from '../generated/index.js';

// The phase-wide side of ReadinessStatus, sent to everyone in the game when it changes.
export interface ReadinessCounts {
  gameId: string;
  phaseId: string;
  readyCount: number;
  affectedCount: number;
  graceActive: boolean;
  skipGraceVotes: number;
  // ISO time the grace window closes; null outside grace.
  graceEndsAt: string | null;
}

export interface PhaseResolved {
  gameId: string;
  resolvedPhaseId: string;
  // Keyed by each order's unit; a build is keyed by its build site.
  results: Partial<Record<string, OrderResult>>;
  // The phase now open, or null when this resolution ended the game. Readiness is per player, so
  // clients fetch it separately.
  nextPhase: Omit<Phase, 'readiness'> | null;
}

// A human seat missed a phase; at 3 in a row it locks and defaults play for it.
export interface CivilDisorderChanged {
  gameId: string;
  playerId: string;
  afkCounter: number;
  locked: boolean;
}

export interface GameEnded {
  gameId: string;
  status: 'finished' | 'abandoned';
  // Set on a solo win; a finished game without one was drawn.
  winnerPower: Power | null;
}

// The creator cancelled a game still forming; the game no longer exists.
export interface GameCancelled {
  gameId: string;
}

// A forming game's roster changed: someone joined or left. Clients refetch the game.
export interface PlayersChanged {
  gameId: string;
}

// The game left forming: the creator started it or the seventh player joined. Clients refetch the
// game and its first phase.
export interface GameStarted {
  gameId: string;
}

export interface ClientToServerEvents {
  'health:ping': () => void;
  'game:join': (payload: { gameId: string }, ack: (result: { ok: boolean }) => void) => void;
}

export interface ServerToClientEvents {
  'health:pong': (payload: { timestamp: number }) => void;
  'health:tick': (payload: { at: number }) => void;
  'message:dm': (message: Message) => void;
  'message:new': (message: Message) => void;
  'ready:changed': (counts: ReadinessCounts) => void;
  'skip-grace:changed': (counts: ReadinessCounts) => void;
  'phase:resolved': (payload: PhaseResolved) => void;
  'cd:changed': (payload: CivilDisorderChanged) => void;
  'game:ended': (payload: GameEnded) => void;
  'game:cancelled': (payload: GameCancelled) => void;
  'players:changed': (payload: PlayersChanged) => void;
  'game:started': (payload: GameStarted) => void;
}
