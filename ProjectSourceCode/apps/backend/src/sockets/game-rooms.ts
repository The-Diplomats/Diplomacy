import { gameRoom, playerRoom } from '@diplomacy/contracts';

import { logger } from '../log.js';
import { db } from '../services/db.js';
import { type DiplomacySocketServer } from '../socket.js';
import { reloadSession, type SessionRequest } from './session-rooms.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerGameRoomHandlers(io: DiplomacySocketServer): void {
  io.on('connection', (socket) => {
    socket.on('game:join', async (payload, ack) => {
      if (typeof ack !== 'function') {
        return;
      }

      const { session } = socket.request as typeof socket.request & SessionRequest;
      const gameId = payload?.gameId;
      if (!session?.user || typeof gameId !== 'string' || !UUID_PATTERN.test(gameId)) {
        ack({ ok: false });
        return;
      }

      try {
        const user = (await reloadSession(session)) ? session.user : undefined;
        if (!user) {
          ack({ ok: false });
          return;
        }
        const player = await db.players.findByUserInGame({ gameId, userId: user.id });
        if (!player) {
          ack({ ok: false });
          return;
        }
        // The stored id, not the client's spelling: Postgres matches an uppercase UUID, but events
        // are sent to rooms built from the lowercase id it returns.
        const rooms = [gameRoom(player.gameId), playerRoom(player.gameId, player.id)];
        await socket.join(rooms);
        // A leave that committed after the read above may have cleared the rooms before this join.
        if (!(await db.players.findInGame({ gameId: player.gameId, playerId: player.id }))) {
          for (const room of rooms) {
            await socket.leave(room);
          }
          ack({ ok: false });
          return;
        }
        ack({ ok: true });
      } catch (err) {
        logger.error({ err, gameId }, 'game:join failed');
        ack({ ok: false });
      }
    });
  });
}
