import type { DbClient } from '@diplomacy/db';

import { seedCanary } from './canary.js';
import { seedE2eAuth } from './e2e-auth.js';
import { seedE2eGame } from './e2e-game.js';
import { seedE2eLobby } from './e2e-lobby.js';

export const SCENARIOS: Record<string, (db: DbClient) => Promise<void>> = {
  canary: seedCanary,
  'e2e-auth': seedE2eAuth,
  'e2e-game': seedE2eGame,
  'e2e-lobby': seedE2eLobby,
};
