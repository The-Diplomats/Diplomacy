import type { Message, Player } from '@diplomacy/contracts';
import {
  type QueryClient,
  type QueryKey,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useSession } from '../../auth/useSession';
import { getDmThread, getGameMessages, getGamePlayers, postDm, postGameMessage } from '../api';

export function gameMessagesQueryKey(gameId: string) {
  return ['games', gameId, 'messages'] as const;
}

export function dmThreadQueryKey(gameId: string, participantId: string) {
  return ['games', gameId, 'messages', 'dm', participantId] as const;
}

export function gamePlayersQueryKey(gameId: string) {
  return ['games', gameId, 'players'] as const;
}

export function appendMessage(
  queryClient: QueryClient,
  queryKey: QueryKey,
  message: Message,
): void {
  queryClient.setQueryData<Message[]>(queryKey, (current = []) =>
    current.some((existing) => existing.id === message.id) ? current : [...current, message],
  );
}

export function useGameMessages(gameId: string) {
  return useQuery({
    queryKey: gameMessagesQueryKey(gameId),
    queryFn: ({ signal }) => getGameMessages(gameId, signal),
  });
}

export function useSendMessage(gameId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => postGameMessage(gameId, text),
    onSuccess: (message) => appendMessage(queryClient, gameMessagesQueryKey(gameId), message),
  });
}

export function useGamePlayers(gameId: string) {
  return useQuery({
    queryKey: gamePlayersQueryKey(gameId),
    queryFn: ({ signal }) => getGamePlayers(gameId, signal),
  });
}

export function useMyPlayer(gameId: string): Player | undefined {
  const { data: players = [] } = useGamePlayers(gameId);
  const { data: session } = useSession();
  return players.find((player) => player.userId === session?.id);
}

export function useDmThread(gameId: string, participantId: string | null) {
  return useQuery({
    queryKey: dmThreadQueryKey(gameId, participantId ?? ''),
    queryFn: ({ signal }) => getDmThread(gameId, participantId ?? '', signal),
    enabled: participantId !== null,
  });
}

export function useLatestMessage(
  gameId: string,
  participantId: string | null,
): Message | undefined {
  const publicThread = useGameMessages(gameId);
  const dmThread = useDmThread(gameId, participantId);
  const messages = participantId === null ? publicThread.data : dmThread.data;
  return messages?.at(-1);
}

export function useSendDm(gameId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ participantId, text }: { participantId: string; text: string }) =>
      postDm(gameId, participantId, text),
    onSuccess: (message, { participantId }) =>
      appendMessage(queryClient, dmThreadQueryKey(gameId, participantId), message),
  });
}
