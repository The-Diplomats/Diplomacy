import type { BoardState, GameDetail, OrderInput, Phase, Power } from '@diplomacy/contracts';
import { useMemo, useState } from 'react';

import type { DrawnOrder } from '../../map/layers/OrderArrows';
import type { Clock } from './clock';
import { usePhaseHistory, useResolvedPhase } from './use-timeline';

type Options = {
  gameId: string;
  detail?: GameDetail;
  /** The phase in progress, while the game is on. */
  current?: Phase;
  viewerPower?: Power | null;
  myOrders: readonly OrderInput[];
};

/**
 * Which board is on screen: the phase in progress, a past phase picked from the timeline, or the
 * board an ended game finished on. A past phase shows every power's orders and how they fared.
 */
export function useBoardView({ gameId, detail, current, viewerPower, myOrders }: Options) {
  const [viewedPhaseId, setViewedPhaseId] = useState<string | null>(null);
  const status = detail?.game.status;
  const ended = status === 'finished' || status === 'abandoned';
  const history = usePhaseHistory(gameId, current !== undefined || ended);
  const viewed = useResolvedPhase(gameId, viewedPhaseId);

  const viewingPast = viewedPhaseId !== null;
  const past = viewingPast ? viewed.data : undefined;
  const finalBoard = ended ? (detail?.finalBoard ?? undefined) : undefined;
  const board: BoardState | undefined = past?.boardState ?? current?.boardState ?? finalBoard;

  // Only whether there is a current phase matters, not each readiness patch that replaces it.
  const hasCurrent = current !== undefined;
  const drawnOrders = useMemo<DrawnOrder[]>(() => {
    if (past) {
      return past.orders.map(({ power, order, result }) => ({ order, power, result }));
    }
    // A past phase still loading shows none, rather than the player's orders on the wrong board.
    if (viewingPast || !hasCurrent || !viewerPower) {
      return [];
    }
    return myOrders.map((order) => ({ order, power: viewerPower }));
  }, [hasCurrent, myOrders, past, viewerPower, viewingPast]);

  const now: { clock: Clock; ended: boolean } | null = current
    ? { clock: clockOf(current.boardState), ended: false }
    : finalBoard
      ? { clock: clockOf(finalBoard), ended: true }
      : null;

  return {
    /** The past phase picked, or null for the board now. */
    viewedPhaseId,
    view: setViewedPhaseId,
    /** True once a past phase is picked, even before it has loaded. */
    viewingPast,
    viewedClock: past ? clockOf(past.boardState) : undefined,
    viewFailed: viewingPast && viewed.isError,
    retryView: () => void viewed.refetch(),
    /** The board the game ended on, which has no phase of its own. */
    showingFinalBoard: !viewingPast && finalBoard !== undefined && !current,
    board,
    drawnOrders,
    history,
    now,
  };
}

function clockOf(board: BoardState): Clock {
  return { year: board.year, season: board.season, phaseType: board.phaseType };
}
