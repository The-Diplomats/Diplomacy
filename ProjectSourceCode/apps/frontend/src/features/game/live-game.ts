import type {
  CivilDisorderChanged,
  GameDetail,
  GameEnded,
  Phase,
  PhaseResolved,
  User,
} from '@diplomacy/contracts';
import { AFK_LOCK_THRESHOLD } from '@diplomacy/game-types';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { phaseLabel } from '../../lib/phase-format';
import { sessionQueryKey } from '../auth/useSession';
import { currentPhaseQueryKey, gameQueryKey } from './hooks';
import { PENDING_READINESS } from './ready/use-readiness';
import { useGameSocket } from './socket/context';

/**
 * Applies what the server says happened as phases resolve: the next board, missed phases, and the
 * game's end, which is returned until the player dismisses it. The provider refetches the game on
 * each resolution as well; this shows the result before that lands.
 */
export function useLiveGame(gameId: string) {
  const socket = useGameSocket();
  const queryClient = useQueryClient();
  const [ended, setEnded] = useState<GameEnded | null>(null);

  useEffect(() => {
    function showNextPhase({ gameId: resolvedGameId, resolvedPhaseId, nextPhase }: PhaseResolved) {
      if (resolvedGameId !== gameId) {
        return;
      }
      const key = currentPhaseQueryKey(gameId);
      const resolved = queryClient.getQueryData<Phase>(key);
      // A refetch may already have brought the next phase, with the player's real readiness.
      if (nextPhase && resolved?.id !== nextPhase.id) {
        // Readiness is per player and isn't in the event; the refetch brings the player's own.
        queryClient.setQueryData<Phase>(key, { ...nextPhase, readiness: PENDING_READINESS });
      }
      // Events missed while offline aren't replayed, so the phase on screen may not be this one.
      if (resolved?.id === resolvedPhaseId && nextPhase) {
        toast.info(`${phaseLabel(clockOf(resolved))} resolved`, {
          id: `phase-resolved-${gameId}`,
          description: `Now ${phaseLabel(clockOf(nextPhase))}.`,
        });
      }
    }

    function applyCivilDisorder(change: CivilDisorderChanged) {
      if (change.gameId !== gameId) {
        return;
      }
      const detail = patchSeat(queryClient, change);
      const me = queryClient.getQueryData<User | null>(sessionQueryKey);
      const seat = detail?.players.find((player) => player.id === change.playerId);
      if (me && seat?.userId === me.id) {
        warnAboutMissedPhases(gameId, change);
      }
    }

    function showEnd(end: GameEnded) {
      if (end.gameId === gameId) {
        setEnded(end);
      }
    }

    socket.on('phase:resolved', showNextPhase);
    socket.on('cd:changed', applyCivilDisorder);
    socket.on('game:ended', showEnd);
    return () => {
      socket.off('phase:resolved', showNextPhase);
      socket.off('cd:changed', applyCivilDisorder);
      socket.off('game:ended', showEnd);
    };
  }, [gameId, queryClient, socket]);

  return { ended, dismissEnded: () => setEnded(null) };
}

function patchSeat(
  queryClient: QueryClient,
  { gameId, playerId, afkCounter, locked }: CivilDisorderChanged,
): GameDetail | undefined {
  return queryClient.setQueryData<GameDetail>(
    gameQueryKey(gameId),
    (detail) =>
      detail && {
        ...detail,
        players: detail.players.map((player) =>
          player.id === playerId ? { ...player, afkCounter, locked } : player,
        ),
      },
  );
}

function warnAboutMissedPhases(gameId: string, { afkCounter, locked }: CivilDisorderChanged): void {
  const id = `missed-phases-${gameId}`;
  if (locked) {
    toast.error('Your seat is locked', {
      id,
      description: `You missed ${AFK_LOCK_THRESHOLD} phases in a row, so your units take default orders from now on.`,
      duration: Infinity,
    });
  } else if (afkCounter > 0) {
    toast.warning(`You missed a phase (${afkCounter} of ${AFK_LOCK_THRESHOLD})`, {
      id,
      description: `Give orders or mark ready each phase. After ${AFK_LOCK_THRESHOLD} in a row your seat locks.`,
    });
  }
}

function clockOf(phase: Pick<Phase, 'phaseType' | 'boardState'>) {
  return {
    year: phase.boardState.year,
    season: phase.boardState.season,
    phaseType: phase.phaseType,
  };
}
