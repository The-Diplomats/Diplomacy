import type { GameDetail } from '@diplomacy/contracts';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { ApiError } from '../../api/client';
import { useSession } from '../auth/useSession';
import { joinGame } from '../lobby/api';
import { cancelGame, getGame, leaveGame, startGame } from './api';

// A visitor isn't in the game's socket room, so their view of a forming game polls instead.
const VISITOR_REFRESH_MS = 10_000;

export function gameQueryKey(gameId: string) {
  return ['games', gameId] as const;
}

export function cancelGameMutationKey(gameId: string) {
  return ['games', gameId, 'cancel'] as const;
}

export function isSeated(detail: GameDetail, userId: string | undefined): boolean {
  return detail.players.some((player) => player.userId === userId);
}

export function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function useGame(gameId: string) {
  const { data: session } = useSession();
  return useQuery({
    queryKey: gameQueryKey(gameId),
    queryFn: ({ signal }) => getGame(gameId, signal),
    refetchInterval: ({ state }) =>
      state.status === 'success' &&
      state.data?.game.status === 'forming' &&
      !isSeated(state.data, session?.id)
        ? VISITOR_REFRESH_MS
        : false,
  });
}

export function useJoinWaitingGame(gameId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => joinGame(gameId),
    onSuccess: (detail) => replaceGame(queryClient, detail),
    onError: () => refetchGame(queryClient, gameId),
  });
}

export function useStartGame(gameId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => startGame(gameId),
    onSuccess: (detail) => replaceGame(queryClient, detail),
    onError: () => refetchGame(queryClient, gameId),
  });
}

export function useLeaveGame(gameId: string) {
  return useExitGame(gameId, leaveGame);
}

export function useCancelGame(gameId: string) {
  return useExitGame(gameId, cancelGame, cancelGameMutationKey(gameId));
}

// On the mutation, not the button: the page may be gone by then, as when the cancel's own
// `game:cancelled` event arrives first.
function useExitGame(
  gameId: string,
  exit: (gameId: string) => Promise<void>,
  mutationKey?: readonly unknown[],
) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationKey,
    mutationFn: () => exit(gameId),
    onSuccess: () => {
      navigate('/lobby', { replace: true });
      queryClient.removeQueries({ queryKey: gameQueryKey(gameId) });
    },
    onError: () => refetchGame(queryClient, gameId),
  });
}

// A poll already in flight would land after this and put back the game as it was before.
async function replaceGame(queryClient: QueryClient, detail: GameDetail) {
  const queryKey = gameQueryKey(detail.game.id);
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData(queryKey, detail);
}

function refetchGame(queryClient: QueryClient, gameId: string) {
  void queryClient.invalidateQueries({ queryKey: gameQueryKey(gameId) });
}
