import { randomInt } from 'node:crypto';

import { initialBoard } from '@diplomacy/adjudicator';
import { type Power, POWERS } from '@diplomacy/game-types';
import { phaseDeadlineAt } from '@diplomacy/queues';

import type { Game } from '../repositories/games.js';
import type { Phase } from '../repositories/phases.js';
import type { PlayerSeat } from '../repositories/players.js';
import type { TransactionDb } from '../services/db.js';

export const MAX_PLAYERS = POWERS.length;

export function minimumHumans(game: Pick<Game, 'maxAiPowers'>): number {
  return MAX_PLAYERS - game.maxAiPowers;
}

/**
 * Turns a forming game into an active one: random powers for the seated humans, AI seats for the
 * rest, and the Spring 1901 movement phase, which it returns so the caller can arm its deadline
 * once the transaction commits. Run inside the transaction that locked the game row.
 */
export async function startGame(
  transaction: TransactionDb,
  game: Game,
  seats: readonly PlayerSeat[],
  now: Date = new Date(),
): Promise<Phase> {
  const powers = shuffledPowers();
  const humanPowers = powers.slice(0, seats.length);
  for (const [index, seat] of seats.entries()) {
    const power = humanPowers[index];
    if (!power) {
      throw new Error(`Game ${game.id} has more seats than powers`);
    }
    await transaction.players.assignPower(seat.id, power);
  }
  for (const power of powers.slice(seats.length)) {
    await transaction.players.addSeat({ gameId: game.id, userId: null, isAi: true, power });
  }

  const board = initialBoard();
  const phase = await transaction.phases.create({
    gameId: game.id,
    year: board.year,
    season: board.season,
    phaseType: board.phaseType,
    boardState: board,
    deadlineAt: phaseDeadlineAt(board.phaseType, game.movementDeadlineSeconds, now),
  });
  await transaction.games.markActive(game.id, now);
  return phase;
}

// Fisher-Yates with a cryptographic source, so no player can predict or bias their power.
function shuffledPowers(): Power[] {
  const powers = [...POWERS];
  for (let index = powers.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    const current = powers[index];
    const other = powers[swap];
    if (current && other) {
      powers[index] = other;
      powers[swap] = current;
    }
  }
  return powers;
}
