import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';

import { cancelGameMutationKey, gameQueryKey } from '../hooks';
import { GameSocketContext, SocketFactoryContext } from './context';

type Props = {
  gameId: string;
  /** The server only lets seated players into a game's room, so a visitor stays offline. */
  seated: boolean;
  children: ReactNode;
};

export function GameSocketProvider({ gameId, seated, children }: Props) {
  const createSocket = useContext(SocketFactoryContext);
  const [socket] = useState(createSocket);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    if (!seated) {
      return;
    }

    function refetchGame() {
      void queryClient.invalidateQueries({ queryKey: gameQueryKey(gameId) });
    }

    // Events sent before the room join, or while disconnected, never arrive, so every join reloads
    // the game. A refused join means the seat is gone, and the reload shows that too.
    function joinRoom() {
      socket.emit('game:join', { gameId }, refetchGame);
    }

    function leaveCancelledGame() {
      if (queryClient.isMutating({ mutationKey: cancelGameMutationKey(gameId) }) === 0) {
        toast.info('This game was cancelled.', { id: `game-cancelled-${gameId}` });
      }
      navigate('/lobby', { replace: true });
      queryClient.removeQueries({ queryKey: gameQueryKey(gameId) });
    }

    // The client doesn't retry after the server closes the connection, as on a sign-out elsewhere.
    function onDisconnect(reason: string) {
      if (reason === 'io server disconnect') {
        reportLostConnection();
      }
    }

    function reportLostConnection() {
      toast.error('Lost connection to the game', {
        id: `game-offline-${gameId}`,
        description: "Moves and messages from others won't show until you reload.",
        duration: Infinity,
        action: { label: 'Reload', onClick: () => window.location.reload() },
      });
    }

    socket.on('connect', joinRoom);
    socket.on('disconnect', onDisconnect);
    socket.on('players:changed', refetchGame);
    socket.on('game:started', refetchGame);
    socket.on('phase:resolved', refetchGame);
    socket.on('game:cancelled', leaveCancelledGame);
    socket.io.on('reconnect_failed', reportLostConnection);
    socket.connect();

    return () => {
      socket.off('connect', joinRoom);
      socket.off('disconnect', onDisconnect);
      socket.off('players:changed', refetchGame);
      socket.off('game:started', refetchGame);
      socket.off('phase:resolved', refetchGame);
      socket.off('game:cancelled', leaveCancelledGame);
      socket.io.off('reconnect_failed', reportLostConnection);
      socket.disconnect();
    };
  }, [gameId, navigate, queryClient, seated, socket]);

  return <GameSocketContext.Provider value={socket}>{children}</GameSocketContext.Provider>;
}
