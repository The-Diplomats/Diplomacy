import type { CreateGameRequest, Game } from '@diplomacy/contracts';
import {
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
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

export function useCreateGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGameRequest) => createGame(body),
    onSuccess: () => markListsStale(queryClient),
  });
}

// The refetch after a failed join can remove the card that asked, so the hook reports the
// failure, not the card.
export function useJoinGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (game: Game) => joinGame(game.id),
    onSuccess: () => markListsStale(queryClient),
    onError: (error, game) => {
      toast.error(`Couldn't join ${game.name}`, { description: problemMessage(error) });
      refetchShownLists(queryClient);
    },
  });
}

export function useJoinGameByCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteCode: string) => joinGameByCode(inviteCode),
    onSuccess: () => markListsStale(queryClient),
    onError: () => refetchShownLists(queryClient),
  });
}

// After a create or join the player is off to the game, so the lists refetch when the lobby
// mounts again rather than now.
function markListsStale(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey, refetchType: 'none' });
}

// Not awaited, so the error shows without waiting for every loaded page.
function refetchShownLists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: lobbyListsQueryKey });
}
