import type { Order as OrderBody, Phase as PhaseBody } from '@diplomacy/contracts';
import type { BoardState } from '@diplomacy/game-types';
import { type ReadinessSummary, summarizeReadiness } from '@diplomacy/queues';

import type { Failure } from '../../../http/problem.js';
import type { SavedOrder } from '../../../repositories/orders.js';
import type { Phase } from '../../../repositories/phases.js';
import type { TransactionDb } from '../../../services/db.js';

// Games in progress are invisible to non-members, so they get the same 404 as a missing game.
export const NOT_FOUND: Failure = { status: 404, detail: 'Game not found.' };

export async function currentSummary(
  repositories: Pick<TransactionDb, 'players' | 'phaseReadiness'>,
  phase: Phase,
): Promise<ReadinessSummary> {
  return summarizeReadiness(
    phase,
    await repositories.players.findByGame(phase.gameId),
    await repositories.phaseReadiness.listByPhase(phase.id),
  );
}

export function toOrderBody(saved: SavedOrder): OrderBody {
  return { id: saved.id, order: saved.order, result: saved.result };
}

// The domain board uses read-only arrays; the response type wants its own copies.
export function toBoardBody(board: BoardState): PhaseBody['boardState'] {
  return {
    ...board,
    units: [...board.units],
    dislodged: [...board.dislodged],
    standoffs: [...board.standoffs],
  };
}
