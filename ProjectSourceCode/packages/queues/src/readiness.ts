import { affectedPowers } from '@diplomacy/adjudicator';
import type { ReadinessCounts, ReadinessStatus } from '@diplomacy/contracts';
import type { BoardState, Power } from '@diplomacy/game-types';

// The fields the readiness rules read. Database rows satisfy these shapes, so this package needs
// no database dependency.
export interface ReadinessPhase {
  readonly id: string;
  readonly gameId: string;
  readonly boardState: BoardState;
}

export interface ReadinessSeat {
  readonly id: string;
  readonly power: Power | null;
  readonly locked: boolean;
}

export interface ReadinessRow {
  readonly playerId: string;
  readonly isReady: boolean;
  readonly skipGraceVote: boolean;
}

export interface ReadinessSummary {
  readonly phase: ReadinessPhase;
  // Players who must act this phase: their power has a decision to make and they aren't locked.
  readonly affected: ReadonlySet<string>;
  readonly ready: ReadonlySet<string>;
  readonly skipGraceVoters: ReadonlySet<string>;
}

/**
 * Who has to act this phase and who is done. A locked player is left out: defaults stand in for
 * them, so counting them would hold every phase to its deadline. AI seats count until their turn
 * commits.
 */
export function summarizeReadiness(
  phase: ReadinessPhase,
  seats: readonly ReadinessSeat[],
  rows: readonly ReadinessRow[],
): ReadinessSummary {
  const powers = new Set(affectedPowers(phase.boardState));
  const affected = new Set(
    seats
      .filter((seat) => seat.power !== null && powers.has(seat.power) && !seat.locked)
      .map((seat) => seat.id),
  );
  const rowsFromAffected = rows.filter((row) => affected.has(row.playerId));
  return {
    phase,
    affected,
    ready: new Set(rowsFromAffected.filter((row) => row.isReady).map((row) => row.playerId)),
    skipGraceVoters: new Set(
      rowsFromAffected.filter((row) => row.skipGraceVote).map((row) => row.playerId),
    ),
  };
}

// Everyone who must act is ready, which opens the grace window before the phase resolves.
export function isGraceActive(summary: ReadinessSummary): boolean {
  return summary.affected.size > 0 && summary.ready.size === summary.affected.size;
}

// Everyone who must act is ready and has voted to skip the rest of the grace window.
export function isSkipUnanimous(summary: ReadinessSummary): boolean {
  return isGraceActive(summary) && summary.skipGraceVoters.size === summary.affected.size;
}

export function readinessCounts(summary: ReadinessSummary): ReadinessCounts {
  return {
    gameId: summary.phase.gameId,
    phaseId: summary.phase.id,
    readyCount: summary.ready.size,
    affectedCount: summary.affected.size,
    graceActive: isGraceActive(summary),
    skipGraceVotes: summary.skipGraceVoters.size,
  };
}

export function readinessStatusFor(summary: ReadinessSummary, playerId: string): ReadinessStatus {
  const { readyCount, affectedCount, graceActive, skipGraceVotes } = readinessCounts(summary);
  return {
    affected: summary.affected.has(playerId),
    ready: summary.ready.has(playerId),
    readyCount,
    affectedCount,
    graceActive,
    skipGraceVotes,
  };
}
