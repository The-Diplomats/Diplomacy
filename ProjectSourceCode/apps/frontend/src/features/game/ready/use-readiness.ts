import type { Phase, ReadinessCounts, ReadinessStatus } from '@diplomacy/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ApiError } from '../../../api/client';
import { problemMessage } from '../../../api/errors';
import { setReady, skipGrace } from '../api';
import { currentPhaseQueryKey, gameQueryKey, phaseWritesScope } from '../hooks';
import { useGameSocket } from '../socket/context';

/**
 * Stands in for a phase's readiness until the server sends the player's own: who must act changes
 * from phase to phase, so nothing about the last one carries over. Recognised by its impossible
 * count, not by identity, since the query cache copies values it stores.
 */
export const PENDING_READINESS: ReadinessStatus = {
  affected: false,
  ready: false,
  readyCount: 0,
  affectedCount: -1,
  graceActive: false,
  skipGraceVotes: 0,
  graceEndsAt: null,
};

export type Readiness = {
  status?: ReadinessStatus;
  /** Whether this player has voted to skip the grace period now running. */
  votedSkip: boolean;
  pending: boolean;
  setReady: (ready: boolean) => void;
  skipGrace: () => void;
};

/** The player's readiness in the current phase, kept current by the game's readiness events. */
export function useReadiness(gameId: string, phase: Phase | undefined): Readiness {
  const queryClient = useQueryClient();
  const socket = useGameSocket();
  // The server doesn't say who voted, so this player's own vote is remembered per grace period.
  const [voted, setVoted] = useState<string | null>(null);

  const ready = useMutation({
    scope: phaseWritesScope(gameId),
    mutationFn: (change: { phaseId: string; ready: boolean }) =>
      setReady(gameId, change.phaseId, change.ready),
    onMutate: ({ phaseId, ready }) => patchReadiness(queryClient, gameId, phaseId, { ready }),
    onSuccess: (status, { phaseId }) => applyOwn(phaseId, status),
    onError: (error) => reportFailure(queryClient, gameId, error),
  });
  const skip = useMutation({
    scope: phaseWritesScope(gameId),
    mutationFn: (phaseId: string) => skipGrace(gameId, phaseId),
    onSuccess: (status, phaseId) => {
      setVoted(graceKey(phaseId, status));
      return applyOwn(phaseId, status);
    },
    onError: (error) => reportFailure(queryClient, gameId, error),
  });

  useEffect(() => {
    function applyCounts({ gameId: countsGameId, phaseId, ...counts }: ReadinessCounts) {
      if (countsGameId === gameId) {
        patchReadiness(queryClient, gameId, phaseId, counts);
      }
    }
    socket.on('ready:changed', applyCounts);
    socket.on('skip-grace:changed', applyCounts);
    return () => {
      socket.off('ready:changed', applyCounts);
      socket.off('skip-grace:changed', applyCounts);
    };
  }, [gameId, queryClient, socket]);

  // Returned from onSuccess, so a write queued behind this one waits for the reload: an order save
  // landing first would otherwise have its `ready: false` replaced by the older phase.
  async function applyOwn(phaseId: string, status: ReadinessStatus) {
    patchReadiness(queryClient, gameId, phaseId, ownPart(status));
    // The new counts come by broadcast; without a connection none will, so ask for them.
    if (!socket.connected) {
      await queryClient.invalidateQueries({ queryKey: currentPhaseQueryKey(gameId) });
    }
  }

  const status = phase && !isPending(phase.readiness) ? phase.readiness : undefined;
  return {
    status,
    votedSkip: phase !== undefined && status !== undefined && voted === graceKey(phase.id, status),
    pending: ready.isPending || skip.isPending,
    setReady: (next) => {
      if (phase) {
        ready.mutate({ phaseId: phase.id, ready: next });
      }
    },
    skipGrace: () => {
      if (phase) {
        skip.mutate(phase.id);
      }
    },
  };
}

/** Writes readiness into the cached current phase, if it is still the phase the change is for. */
export function patchReadiness(
  queryClient: QueryClient,
  gameId: string,
  phaseId: string,
  patch: Partial<ReadinessStatus>,
): void {
  // A pending placeholder stays as it is; the refetch replacing it brings the counts too.
  queryClient.setQueryData<Phase>(currentPhaseQueryKey(gameId), (phase) =>
    phase?.id === phaseId && !isPending(phase.readiness)
      ? { ...phase, readiness: { ...phase.readiness, ...patch } }
      : phase,
  );
}

function isPending(readiness: ReadinessStatus): boolean {
  return readiness.affectedCount === PENDING_READINESS.affectedCount;
}

function reportFailure(queryClient: QueryClient, gameId: string, error: unknown): void {
  if (error instanceof ApiError && error.status === 409) {
    toast.info(problemMessage(error), { id: `ready-failed-${gameId}` });
  } else {
    toast.error(problemMessage(error), { id: `ready-failed-${gameId}` });
  }
  void queryClient.invalidateQueries({ queryKey: gameQueryKey(gameId) });
}

// The counts in a response were broadcast before it was sent, and a newer broadcast may already be in.
function ownPart({ affected, ready }: ReadinessStatus): Partial<ReadinessStatus> {
  return { affected, ready };
}

function graceKey(phaseId: string, status: ReadinessStatus): string {
  return `${phaseId}:${status.graceEndsAt}`;
}
