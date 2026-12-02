import { createDbClient, type DbClient, games, players } from '@diplomacy/db';
import { and, eq } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { logger } from '../log.js';
import { createUserRepository } from '../repositories/users.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to seed in production');
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl?.trim()) {
  throw new Error('DATABASE_URL is required');
}

const TEAMMATES = [
  { email: 'brynne@diplomacy.gg', username: 'brynne' },
  { email: 'nabl@diplomacy.gg', username: 'nate' },
  { email: 'deven@diplomacy.gg', username: 'deven' },
  { email: 'rez@diplomacy.gg', username: 'rez' },
  { email: 'justin@diplomacy.gg', username: 'justin' },
];

const SHARED_PASSWORD = 'diplomacy-dev-shared';

const LOCAL_TABLE = { name: 'Local Table', creator: 'rez@diplomacy.gg' };

async function main(): Promise<void> {
  const client = createDbClient(databaseUrl!);
  const users = createUserRepository(client);

  logger.info('seeding dev users');
  const passwordHash = await hashPassword(SHARED_PASSWORD);
  const userIds = new Map<string, string>();

  for (const { email, username } of TEAMMATES) {
    const existing = await users.findByEmail(email);
    if (existing) {
      logger.info({ email }, 'already seeded, skipping');
      userIds.set(email, existing.id);
      continue;
    }
    const user = await users.create({ email, username, passwordHash });
    if (!user) {
      logger.warn({ email, username }, 'conflict on insert, skipping');
      continue;
    }
    await users.markEmailVerified(user.id);
    userIds.set(email, user.id);
    logger.info({ email, username }, 'seeded');
  }

  await seedLocalTable(client, userIds);

  logger.info({ password: SHARED_PASSWORD }, 'done. log in with any seeded email or username.');
  await client.$client.end();
}

// Runs on every `pnpm dev`, so a table already started is left alone and a fresh one is added.
async function seedLocalTable(client: DbClient, userIds: Map<string, string>): Promise<void> {
  const creatorId = userIds.get(LOCAL_TABLE.creator);
  if (!creatorId) {
    logger.warn({ creator: LOCAL_TABLE.creator }, 'creator missing, skipping the local table');
    return;
  }
  const waiting = await client
    .select({ id: games.id })
    .from(games)
    .where(
      and(
        eq(games.name, LOCAL_TABLE.name),
        eq(games.createdByUserId, creatorId),
        eq(games.status, 'forming'),
      ),
    )
    .limit(1);
  if (waiting.length > 0) {
    logger.info({ game: LOCAL_TABLE.name }, 'local table already waiting, skipping');
    return;
  }
  const seated = [creatorId, ...[...userIds.values()].filter((id) => id !== creatorId)];
  await client.transaction(async (tx) => {
    const [game] = await tx
      .insert(games)
      .values({ name: LOCAL_TABLE.name, createdByUserId: creatorId })
      .returning({ id: games.id });
    if (!game) {
      throw new Error('Local table insert returned no row');
    }
    await tx.insert(players).values(seated.map((userId) => ({ gameId: game.id, userId })));
  });
  logger.info({ game: LOCAL_TABLE.name, players: seated.length }, 'seeded the local table');
}

main().catch((err: unknown) => {
  logger.error({ err }, 'seed failed');
  process.exit(1);
});
