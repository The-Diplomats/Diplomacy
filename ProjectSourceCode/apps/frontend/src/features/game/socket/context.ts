import { createContext, useContext } from 'react';

import { createGameSocket, type GameSocket } from '../../../api/socket';

/** Tests provide a fake socket here. */
export const SocketFactoryContext = createContext<() => GameSocket>(createGameSocket);

export const GameSocketContext = createContext<GameSocket | null>(null);

export function useGameSocket(): GameSocket {
  const socket = useContext(GameSocketContext);
  if (!socket) {
    throw new Error('useGameSocket must be used inside GameSocketProvider');
  }
  return socket;
}
