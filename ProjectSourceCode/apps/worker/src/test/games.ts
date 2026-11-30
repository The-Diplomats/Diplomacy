import { randomUUID } from 'node:crypto';

import { initialBoard } from '@diplomacy/adjudicator';
import { createDbClient, type DbClient, games, phases, players, users } from '@diplomacy/db';
import { type BoardState, type Power, POWERS } from '@diplomacy/game-types';
import { inArray } from 'drizzle-orm';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl?.trim()) {
  throw new Error('DATABASE_URL is required for worker tests. Start the stack with pnpm dev.');
}

export function createTestDb(): DbClient {
  return createDbClient(databaseUrl!);
}

export interface SeededGame {
  readonly gameId: string;
  readonly phaseId: string;
  readonly userIds: readonly string[];
  // Player id per power.
  readonly seats: ReadonlyMap<Power, string>;
}

export interface SeedOptions {
  // Powers held by humans; AI seats hold the rest.
  readonly humans: readonly Power[];
  readonly board?: BoardState;
  // Defaults to a moment ago, so a deadline job resolves the phase.
  readonly deadlineAt?: Date;
  readonly afkCounters?: Partial<Record<Power, number>>;
}

/** An active game with all seven seats and one open phase, written straight to the database. */
export async function seedGame(db: DbClient, options: SeedOptions): Promise<SeededGame> {
  const userRows = await db
    .insert(users)
    .values(
      options.humans.map(() => {
        const id = randomUUID().slice(0, 8);
        return { email: `worker-${id}@test.local`, username: `worker_${id}` };
      }),
    )
    .returning({ id: users.id });
  const userIds = userRows.map((row) => row.id);

  const [game] = await db
    .insert(games)
    .values({
      name: 'Worker test',
      status: 'active',
      createdByUserId: userIds[0] ?? null,
      startedAt: new Date(),
    })
    .returning();
  if (!game) {
    throw new Error('expected a game');
  }

  const seatRows = await db
    .insert(players)
    .values(
      POWERS.map((power) => {
        const userId = userIds[options.humans.indexOf(power)] ?? null;
        return {
          gameId: game.id,
          userId,
          isAi: userId === null,
          power,
          afkCounter: options.afkCounters?.[power] ?? 0,
        };
      }),
    )
    .returning();

  const board = options.board ?? initialBoard();
  const [phase] = await db
    .insert(phases)
    .values({
      gameId: game.id,
      year: board.year,
      season: board.season,
      phaseType: board.phaseType,
      boardState: board,
      deadlineAt: options.deadlineAt ?? new Date(Date.now() - 1_000),
    })
    .returning();
  if (!phase) {
    throw new Error('expected a phase');
  }

  return {
    gameId: game.id,
    phaseId: phase.id,
    userIds,
    seats: new Map(seatRows.map((seat) => [seat.power as Power, seat.id])),
  };
}

/** Deletes seeded games (their seats, phases and orders cascade) and their users. */
export async function deleteSeeded(db: DbClient, seeded: readonly SeededGame[]): Promise<void> {
  if (seeded.length === 0) {
    return;
  }
  await db.delete(games).where(
    inArray(
      games.id,
      seeded.map((game) => game.gameId),
    ),
  );
  const userIds = seeded.flatMap((game) => game.userIds);
  if (userIds.length > 0) {
    await db.delete(users).where(inArray(users.id, userIds));
  }
}
