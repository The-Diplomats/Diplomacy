import { type RequestHandler, Router } from 'express';

import { gameRateLimit } from '../../middleware/game-rate-limits.js';
import { surfaceOnly } from '../../middleware/surface-only.js';
import { authRouter } from './auth/index.js';
import { gamesRouter } from './games/games.js';
import { lifecycleRouter } from './games/lifecycle.js';
import { messagesRouter } from './games/messages.js';
import { phaseWritesRouter } from './games/phase-writes.js';
import { phasesRouter } from './games/phases.js';
import { playersRouter } from './games/players.js';
import { healthRouter } from './health.js';

export function createApiSurface(validator: RequestHandler[]): Router {
  const api = Router();
  api.use(surfaceOnly('api'));
  api.use('/games', gameRateLimit);
  api.use(...validator);
  api.use('/', healthRouter);
  api.use('/auth', authRouter);
  api.use('/games', gamesRouter);
  api.use('/games', lifecycleRouter);
  api.use('/games', messagesRouter);
  api.use('/games', phasesRouter);
  api.use('/games', phaseWritesRouter);
  api.use('/games', playersRouter);
  return api;
}
