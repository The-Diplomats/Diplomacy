import { type DbClient, type MessageRow, messages, players, users } from '@diplomacy/db';
import type { Power } from '@diplomacy/game-types';
import { and, asc, eq, getTableColumns, isNull, or } from 'drizzle-orm';

import { FOREIGN_KEY_VIOLATION, violatedConstraint } from './postgres-errors.js';

export type MessageWithSender = MessageRow & {
  fromUsername: string | null;
  fromPower: Power | null;
};

export interface MessageRepository {
  /**
   * Returns null when the game, the sender's seat or the recipient's seat is gone, which a leave or
   * cancel can do between the caller's seat check and this insert.
   */
  create(input: {
    gameId: string;
    fromPlayerId: string;
    toPlayerId?: string | null;
    text: string;
  }): Promise<MessageRow | null>;
  listPublicByGame(gameId: string): Promise<MessageWithSender[]>;
  listDmThread(input: {
    gameId: string;
    playerId: string;
    otherPlayerId: string;
  }): Promise<MessageWithSender[]>;
}

function selectWithSender(db: DbClient) {
  return db
    .select({
      ...getTableColumns(messages),
      fromUsername: users.username,
      fromPower: players.power,
    })
    .from(messages)
    .innerJoin(players, eq(messages.fromPlayerId, players.id))
    .leftJoin(users, eq(players.userId, users.id));
}

export function createMessageRepository(db: DbClient): MessageRepository {
  return {
    async create({ gameId, fromPlayerId, toPlayerId = null, text }) {
      try {
        const [row] = await db
          .insert(messages)
          .values({ gameId, fromPlayerId, toPlayerId, text })
          .returning();
        if (!row) {
          throw new Error('Failed to save message');
        }
        return row;
      } catch (error) {
        if (violatedConstraint(error, FOREIGN_KEY_VIOLATION) === null) {
          throw error;
        }
        return null;
      }
    },
    async listPublicByGame(gameId) {
      return selectWithSender(db)
        .where(and(eq(messages.gameId, gameId), isNull(messages.toPlayerId)))
        .orderBy(asc(messages.createdAt));
    },
    async listDmThread({ gameId, playerId, otherPlayerId }) {
      return selectWithSender(db)
        .where(
          and(
            eq(messages.gameId, gameId),
            or(
              and(eq(messages.fromPlayerId, playerId), eq(messages.toPlayerId, otherPlayerId)),
              and(eq(messages.fromPlayerId, otherPlayerId), eq(messages.toPlayerId, playerId)),
            ),
          ),
        )
        .orderBy(asc(messages.createdAt));
    },
  };
}
