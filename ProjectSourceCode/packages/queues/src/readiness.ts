import { affectedPowers } from '@diplomacy/adjudicator';
import type { ReadinessCounts, ReadinessStatus } from '@diplomacy/contracts';
import type { BoardState, Power } from '@diplomacy/game-types';

// The fields the readiness rules read. Database rows satisfy these shapes, so this package needs
// no database dependency.
export interface ReadinessPhase {
  readonly id: string;
  readonly gameId: string;
  readonly boardState: BoardState;
  readonly graceEndsAt: Date | null;
}

export interface ReadinessSeat {
  readonly id: string;
  readonly power: Power | null;
  readonly locked: boolean;
  readonly isAi: boolean;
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
 * commits. Once grace opens, every ready AI votes to skip it: un-readying clears every stored
 * vote, and an AI isn't there to vote again. Like a human's, its vote exists only during grace.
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
  const aiSeats = new Set(seats.filter((seat) => seat.isAi).map((seat) => seat.id));
  const rowsFromAffected = rows.filter((row) => affected.has(row.playerId));
  const ready = new Set(rowsFromAffected.filter((row) => row.isReady).map((row) => row.playerId));
  const graceOpen = affected.size > 0 && ready.size === affected.size;
  return {
    phase,
    affected,
    ready,
    skipGraceVoters: new Set(
      rowsFromAffected
        .filter((row) => row.skipGraceVote || (graceOpen && aiSeats.has(row.playerId)))
        .map((row) => row.playerId),
    ),
  };
}

// The AI powers with a decision this phase, each of which needs a turn queued.
export function aiPowersToAct(summary: ReadinessSummary, seats: readonly ReadinessSeat[]): Power[] {
  return seats.flatMap((seat) =>
    seat.isAi && seat.power && summary.affected.has(seat.id) ? [seat.power] : [],
  );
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
    graceEndsAt: isGraceActive(summary) ? (summary.phase.graceEndsAt?.toISOString() ?? null) : null,
  };
}

export function readinessStatusFor(summary: ReadinessSummary, playerId: string): ReadinessStatus {
  const { readyCount, affectedCount, graceActive, skipGraceVotes, graceEndsAt } =
    readinessCounts(summary);
  return {
    affected: summary.affected.has(playerId),
    ready: summary.ready.has(playerId),
    readyCount,
    affectedCount,
    graceActive,
    skipGraceVotes,
    graceEndsAt,
  };
}
