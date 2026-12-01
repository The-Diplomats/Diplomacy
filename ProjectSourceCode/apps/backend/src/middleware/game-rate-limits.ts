import { type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { problem } from '../http/problem.js';

const MINUTE = 60 * 1000;

/**
 * Every game route, reads included, per signed-in user. Signed-out requests pass through to the
 * route's 401. Mounted ahead of request validation, so malformed requests count too.
 */
export const gameRateLimit = createUserRateLimit({
  limit: 300,
  key: (userId) => userId,
  detail: 'Too many requests. Wait a minute and try again.',
});

/**
 * Chat messages, public and DM together, per player in each game. The game id is lower-cased
 * because the API accepts a UUID in either case, and each spelling must not get its own count.
 */
export const chatRateLimit = createUserRateLimit({
  limit: 30,
  key: (userId, req) => `${userId}:${String(req.params.gameId).toLowerCase()}`,
  detail: 'You are sending messages too fast. Wait a moment and try again.',
});

function createUserRateLimit(options: {
  limit: number;
  key: (userId: string, req: Request) => string;
  detail: string;
}): RequestHandler {
  return rateLimit({
    windowMs: MINUTE,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => !req.session.user,
    keyGenerator: (req) => options.key(req.session.user?.id ?? '', req),
    handler: (_req, res) => {
      problem(res, 429, options.detail);
    },
  });
}
