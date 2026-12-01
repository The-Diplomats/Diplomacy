import { gameRoom, type Message, playerRoom, type ReadinessCounts } from '@diplomacy/contracts';

import type { DiplomacySocketServer } from '../socket.js';
import { sessionRoom } from '../sockets/session-rooms.js';

let io: DiplomacySocketServer | undefined;

export function initRealtime(server: DiplomacySocketServer): void {
  io = server;
}

export function broadcastPublicMessage(message: Message): void {
  io?.to(gameRoom(message.gameId)).emit('message:new', message);
}

export function sendPrivateMessage(message: Message): void {
  if (message.toPlayerId === null) {
    return;
  }
  io?.to(playerRoom(message.gameId, message.fromPlayerId))
    .to(playerRoom(message.gameId, message.toPlayerId))
    .emit('message:dm', message);
}

export function broadcastReadiness(
  event: 'ready:changed' | 'skip-grace:changed',
  counts: ReadinessCounts,
): void {
  io?.to(gameRoom(counts.gameId)).emit(event, counts);
}

/**
 * Takes a player who gave up their seat out of the game's rooms, so its chat stops reaching them.
 * With the Redis adapter this lands one Redis round trip later, on every server.
 */
export function removeFromGameRooms(gameId: string, playerId: string): void {
  io?.in(playerRoom(gameId, playerId)).socketsLeave([
    gameRoom(gameId),
    playerRoom(gameId, playerId),
  ]);
}

export function announcePlayersChanged(gameId: string): void {
  io?.to(gameRoom(gameId)).emit('players:changed', { gameId });
}

export function announceStarted(gameId: string): void {
  io?.to(gameRoom(gameId)).emit('game:started', { gameId });
}

/** Tells everyone in a cancelled game, then empties its rooms. */
export function announceCancelled(gameId: string, playerIds: readonly string[]): void {
  io?.to(gameRoom(gameId)).emit('game:cancelled', { gameId });
  io?.in(gameRoom(gameId)).socketsLeave([
    gameRoom(gameId),
    ...playerIds.map((playerId) => playerRoom(gameId, playerId)),
  ]);
}

export function disconnectSession(sessionId: string): void {
  io?.in(sessionRoom(sessionId)).disconnectSockets(true);
}
