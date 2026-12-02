import type { CreateGameRequest } from '@diplomacy/contracts';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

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

// A failed join (full, started, cancelled) also means the list on screen is out of date.
export function useJoinGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (gameId: string) => joinGame(gameId),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
    },
  });
}

export function useJoinGameByCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteCode: string) => joinGameByCode(inviteCode),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
    },
  });
}
