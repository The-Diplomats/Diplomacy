import type { Message } from '../generated/index.js';

// The phase-wide side of ReadinessStatus, sent to everyone in the game when it changes.
export interface ReadinessCounts {
  gameId: string;
  phaseId: string;
  readyCount: number;
  affectedCount: number;
  graceActive: boolean;
  skipGraceVotes: number;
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
}
