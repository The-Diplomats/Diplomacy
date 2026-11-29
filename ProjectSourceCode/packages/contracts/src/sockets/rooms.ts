// Room names shared by the backend (which joins sockets to them) and the worker (which emits to
// them through the Redis emitter), so both spell them the same way.

/** Everyone seated in the game: public events and public chat. */
export function gameRoom(gameId: string): string {
  return `game:${gameId}`;
}

/** One player in one game: messages addressed only to them. */
export function playerRoom(gameId: string, playerId: string): string {
  return `game:${gameId}:player:${playerId}`;
}
