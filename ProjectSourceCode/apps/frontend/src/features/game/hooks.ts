import type { GameDetail } from '@diplomacy/contracts';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiError } from '../../api/client';
import { joinGame } from '../lobby/api';
import { cancelGame, getGame, leaveGame, startGame } from './api';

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
  return useQuery({
    queryKey: gameQueryKey(gameId),
    queryFn: ({ signal }) => getGame(gameId, signal),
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

function useExitGame(
  gameId: string,
  exit: (gameId: string) => Promise<void>,
  mutationKey?: readonly unknown[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey,
    mutationFn: () => exit(gameId),
    onSuccess: () => queryClient.removeQueries({ queryKey: gameQueryKey(gameId) }),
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
