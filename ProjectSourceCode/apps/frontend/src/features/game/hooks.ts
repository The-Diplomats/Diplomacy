import type { GameDetail } from '@diplomacy/contracts';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { ApiError } from '../../api/client';
import { joinGame } from '../lobby/api';
import { cancelGame, getCurrentPhase, getGame, leaveGame, startGame } from './api';

export function gameQueryKey(gameId: string) {
  return ['games', gameId] as const;
}

// Under the game's key, so whatever refreshes the game refreshes its phase too.
export function currentPhaseQueryKey(gameId: string) {
  return ['games', gameId, 'phase'] as const;
}

// Order saves and ready changes run one at a time: a save takes back a ready, so their answers
// must come back in the order they were made.
export function phaseWritesScope(gameId: string) {
  return { id: `phase-writes-${gameId}` };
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

/** The phase in progress; only active games have one. */
export function useCurrentPhase(gameId: string, active: boolean) {
  return useQuery({
    queryKey: currentPhaseQueryKey(gameId),
    queryFn: ({ signal }) => getCurrentPhase(gameId, signal),
    enabled: active,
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

export type ExitAction = {
  run: () => void;
  isPending: boolean;
  error: Error | null;
  reset: () => void;
};

// On the game page, not its buttons: a refetch can replace the buttons mid-request.
export function useGameExits(gameId: string): { leave: ExitAction; cancel: ExitAction } {
  const leave = useExitGame(gameId, leaveGame);
  const cancel = useExitGame(gameId, cancelGame, cancelGameMutationKey(gameId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  function backToLobby() {
    navigate('/lobby', { replace: true });
    queryClient.removeQueries({ queryKey: gameQueryKey(gameId) });
  }

  function exitAction(mutation: typeof leave): ExitAction {
    return {
      run: () => mutation.mutate(undefined, { onSuccess: backToLobby }),
      isPending: mutation.isPending,
      error: mutation.error,
      reset: mutation.reset,
    };
  }

  return { leave: exitAction(leave), cancel: exitAction(cancel) };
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
    onError: () => refetchGame(queryClient, gameId),
  });
}

// A refetch already in flight would land after this and put back the game as it was before.
async function replaceGame(queryClient: QueryClient, detail: GameDetail) {
  const queryKey = gameQueryKey(detail.game.id);
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData(queryKey, detail);
}

function refetchGame(queryClient: QueryClient, gameId: string) {
  void queryClient.invalidateQueries({ queryKey: gameQueryKey(gameId) });
}
