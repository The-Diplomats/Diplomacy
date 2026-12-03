import type { Game as GameBody, GameDetail, PhaseSummary } from '@diplomacy/contracts';

import { MAX_PLAYERS, minimumHumans } from '../../../games/start.js';
import type { Game, ListedGameRow } from '../../../repositories/games.js';
import type { Phase } from '../../../repositories/phases.js';
import { db } from '../../../services/db.js';
import { toBoardBody } from './phase-body.js';
import { toPlayer } from './players.js';

export function toGame(
  game: ListedGameRow,
  playerCount: number,
  isMember: boolean,
  currentPhase: Phase | null,
): GameBody {
  return {
    id: game.id,
    name: game.name,
    status: game.status,
    createdByUserId: game.createdByUserId,
    playerCount,
    maxPlayers: MAX_PLAYERS,
    minPlayers: minimumHumans(game),
    createdAt: game.createdAt.toISOString(),
    private: game.isPrivate,
    // Only seated players may share a private game's code.
    ...(isMember && game.inviteCode ? { inviteCode: game.inviteCode } : {}),
    // The phase is read apart from the game row, so a start committing in between could pair a
    // forming row with the new phase; a forming game never shows one.
    currentPhase: game.status !== 'forming' && currentPhase ? toPhaseSummary(currentPhase) : null,
  };
}

export async function gameDetail(game: Game, viewerId: string): Promise<GameDetail> {
  const [seats, currentPhase] = await Promise.all([
    db.players.listWithUsernamesByGame(game.id),
    db.phases.findCurrent(game.id),
  ]);
  const isMember = seats.some((seat) => seat.userId === viewerId);
  return {
    game: toGame(game, seats.length, isMember, currentPhase),
    players: seats.map(toPlayer),
    finalBoard: isMember && game.finalBoardState ? toBoardBody(game.finalBoardState) : null,
  };
}

// Non-members see only public games still forming. A private game stays invisible so its existence
// isn't confirmed; a started one has nothing to offer them.
export function isVisible(game: Game, isMember: boolean): boolean {
  return isMember || (!game.isPrivate && game.status === 'forming');
}

function toPhaseSummary(phase: Phase): PhaseSummary {
  return {
    id: phase.id,
    year: phase.year,
    season: phase.season,
    phaseType: phase.phaseType,
    deadlineAt: phase.deadlineAt.toISOString(),
  };
}
