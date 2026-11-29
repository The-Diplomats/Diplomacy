import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema/index.js';

export function createDbClient(connectionString: string) {
  if (!connectionString?.trim()) {
    throw new Error('createDbClient: connectionString is required');
  }
  const pool = new pg.Pool({ connectionString });
  pool.on('error', (err) => {
    console.error('postgres pool error:', err);
  });
  return drizzle(pool, { schema });
}

export type DbClient = ReturnType<typeof createDbClient>;

export type DbTransaction = Parameters<Parameters<DbClient['transaction']>[0]>[0];

// The pooled client or an open transaction; repositories accept either.
export type DbExecutor = DbClient | DbTransaction;
