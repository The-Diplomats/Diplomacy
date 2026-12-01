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

/**
 * Joining by invite code, per user. Only failed attempts count, so guessing codes runs out quickly
 * while a player with a real code is never held up.
 */
export const inviteCodeRateLimit = createUserRateLimit({
  limit: 10,
  windowMs: 15 * MINUTE,
  countFailuresOnly: true,
  key: (userId) => userId,
  detail: "Too many invite codes that didn't match. Wait a few minutes and try again.",
});

function createUserRateLimit(options: {
  limit: number;
  windowMs?: number;
  countFailuresOnly?: boolean;
  key: (userId: string, req: Request) => string;
  detail: string;
}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? MINUTE,
    limit: options.limit,
    skipSuccessfulRequests: options.countFailuresOnly ?? false,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => !req.session.user,
    keyGenerator: (req) => options.key(req.session.user?.id ?? '', req),
    handler: (_req, res) => {
      problem(res, 429, options.detail);
    },
  });
}
