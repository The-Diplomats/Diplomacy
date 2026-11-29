import { type DbClient } from '@diplomacy/db';

import { createGameRepository, type GameRepository } from '../repositories/games.js';
import { createMessageRepository, type MessageRepository } from '../repositories/messages.js';
import { createPhaseRepository, type PhaseRepository } from '../repositories/phases.js';
import { createPlayerRepository, type PlayerRepository } from '../repositories/players.js';
import { createUserRepository, type UserRepository } from '../repositories/users.js';
import {
  createVerificationTokenRepository,
  type VerificationTokenRepository,
} from '../repositories/verification-tokens.js';

export interface Db {
  games: GameRepository;
  messages: MessageRepository;
  phases: PhaseRepository;
  players: PlayerRepository;
  users: UserRepository;
  verificationTokens: VerificationTokenRepository;
}

// The repositories that can run inside a transaction.
export type TransactionDb = Pick<Db, 'games' | 'phases' | 'players'>;

// Live binding: handlers import `db` and see whatever `initDb` set.
// `initDb` must be called once at app boot before any handler runs.
export let db: Db;

let _client: DbClient | undefined;

export function initDb(client: DbClient): void {
  _client = client;
  db = {
    games: createGameRepository(client),
    messages: createMessageRepository(client),
    phases: createPhaseRepository(client),
    players: createPlayerRepository(client),
    users: createUserRepository(client),
    verificationTokens: createVerificationTokenRepository(client),
  };
}

/** Runs `work` in one transaction; everything it writes commits together or not at all. */
export async function withTransaction<Result>(
  work: (transaction: TransactionDb) => Promise<Result>,
): Promise<Result> {
  if (!_client) {
    throw new Error('initDb must run before withTransaction');
  }
  return _client.transaction((tx) =>
    work({
      games: createGameRepository(tx),
      phases: createPhaseRepository(tx),
      players: createPlayerRepository(tx),
    }),
  );
}

export async function shutdownDb(): Promise<void> {
  await _client?.$client.end();
}
