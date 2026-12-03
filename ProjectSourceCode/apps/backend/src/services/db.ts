import { type DbClient, type DbExecutor } from '@diplomacy/db';
import type { PgTransactionConfig } from 'drizzle-orm/pg-core';

import { createGameRepository, type GameRepository } from '../repositories/games.js';
import { createMessageRepository, type MessageRepository } from '../repositories/messages.js';
import { createOrderRepository, type OrderRepository } from '../repositories/orders.js';
import {
  createPhaseReadinessRepository,
  type PhaseReadinessRepository,
} from '../repositories/phase-readiness.js';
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
  orders: OrderRepository;
  phaseReadiness: PhaseReadinessRepository;
  phases: PhaseRepository;
  players: PlayerRepository;
  users: UserRepository;
  verificationTokens: VerificationTokenRepository;
}

// The repositories that can run inside a transaction.
export type TransactionDb = Pick<Db, 'games' | 'orders' | 'phaseReadiness' | 'phases' | 'players'>;

// Live binding: handlers import `db` and see whatever `initDb` set.
// `initDb` must be called once at app boot before any handler runs.
export let db: Db;

let _client: DbClient | undefined;

export function initDb(client: DbClient): void {
  _client = client;
  db = {
    ...transactionRepositories(client),
    messages: createMessageRepository(client),
    users: createUserRepository(client),
    verificationTokens: createVerificationTokenRepository(client),
  };
}

/** Runs `work` in one transaction; everything it writes commits together or not at all. */
export async function withTransaction<Result>(
  work: (transaction: TransactionDb) => Promise<Result>,
  config?: PgTransactionConfig,
): Promise<Result> {
  if (!_client) {
    throw new Error('initDb must run before withTransaction');
  }
  return _client.transaction((tx) => work(transactionRepositories(tx)), config);
}

export async function shutdownDb(): Promise<void> {
  await _client?.$client.end();
}

function transactionRepositories(executor: DbExecutor): TransactionDb {
  return {
    games: createGameRepository(executor),
    orders: createOrderRepository(executor),
    phaseReadiness: createPhaseReadinessRepository(executor),
    phases: createPhaseRepository(executor),
    players: createPlayerRepository(executor),
  };
}
