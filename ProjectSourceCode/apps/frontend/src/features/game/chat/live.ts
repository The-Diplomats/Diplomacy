import type { Message, Player, User } from '@diplomacy/contracts';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { sessionQueryKey } from '../../auth/useSession';
import { useGameSocket } from '../socket/context';
import {
  appendMessage,
  dmThreadQueryKey,
  gameMessagesQueryKey,
  gamePlayersQueryKey,
} from './queries';

export function useLiveChat(gameId: string): void {
  const socket = useGameSocket();
  const queryClient = useQueryClient();

  useEffect(() => {
    function addPublicMessage(message: Message) {
      appendMessage(queryClient, gameMessagesQueryKey(gameId), message);
    }

    function addDm(message: Message) {
      const myPlayerId = myPlayerIdFromCache(queryClient, gameId);
      if (!myPlayerId) {
        void queryClient.invalidateQueries({ queryKey: [...gameMessagesQueryKey(gameId), 'dm'] });
        return;
      }
      const otherPlayerId =
        message.fromPlayerId === myPlayerId ? message.toPlayerId : message.fromPlayerId;
      if (otherPlayerId) {
        appendMessage(queryClient, dmThreadQueryKey(gameId, otherPlayerId), message);
      }
    }

    socket.on('message:new', addPublicMessage);
    socket.on('message:dm', addDm);
    return () => {
      socket.off('message:new', addPublicMessage);
      socket.off('message:dm', addDm);
    };
  }, [gameId, queryClient, socket]);
}

function myPlayerIdFromCache(queryClient: QueryClient, gameId: string): string | undefined {
  const session = queryClient.getQueryData<User | null>(sessionQueryKey);
  const players = queryClient.getQueryData<Player[]>(gamePlayersQueryKey(gameId));
  return players?.find((player) => player.userId === session?.id)?.id;
}
