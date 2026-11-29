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

export function disconnectSession(sessionId: string): void {
  io?.in(sessionRoom(sessionId)).disconnectSockets(true);
}
