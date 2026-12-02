import type { CreateGameRequest, Game } from '@diplomacy/contracts';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { problemMessage } from '../../api/errors';
import { createGame, joinGame, joinGameByCode, listGames } from './api';

export type LobbyScope = 'mine' | 'open';
export type LobbyState = 'ongoing' | 'ended';

const PAGE_SIZE = 20;

export const lobbyListsQueryKey = ['games', 'list'] as const;

export function lobbyQueryKey(scope: LobbyScope, state: LobbyState) {
  return [...lobbyListsQueryKey, scope, state] as const;
}

export function useGameList(scope: LobbyScope, state: LobbyState) {
  return useInfiniteQuery({
    queryKey: lobbyQueryKey(scope, state),
    queryFn: ({ pageParam, signal }) =>
      listGames({ scope, state, limit: PAGE_SIZE, cursor: pageParam }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

// Lists refetch in the background: returning the promise would make the mutation, and the
// navigation after it, wait for every loaded page of a list the player is leaving.
export function useCreateGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGameRequest) => createGame(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
    },
  });
}

// A failed join (full, started, cancelled) also means the list on screen is out of date. That
// refetch can remove the card that asked, so the hook reports the failure, not the card.
export function useJoinGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (game: Game) => joinGame(game.id),
    onError: (error, game) => {
      toast.error(`Couldn't join ${game.name}`, { description: problemMessage(error) });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
    },
  });
}

export function useJoinGameByCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteCode: string) => joinGameByCode(inviteCode),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
    },
  });
}
