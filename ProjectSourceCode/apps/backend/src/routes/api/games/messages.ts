import {
  checkMessageText,
  type GetGameDmMessagesPathParams,
  type GetGameMessagesPathParams,
  type Message,
  type MessageList,
  type PostGameDmMessagePathParams,
  type PostGameMessagePathParams,
  type ProblemDetails,
  type SendMessageRequest,
} from '@diplomacy/contracts';
import { maskProfanity } from '@diplomacy/contracts/chat-filter';
import { type Request, type Response, Router } from 'express';

import { chatRateLimit } from '../../../middleware/game-rate-limits.js';
import type { MessageWithSender } from '../../../repositories/messages.js';
import { db } from '../../../services/db.js';
import { broadcastPublicMessage, sendPrivateMessage } from '../../../services/realtime.js';

function toMessage(row: MessageWithSender): Message {
  return {
    id: row.id,
    gameId: row.gameId,
    fromPlayerId: row.fromPlayerId,
    fromUsername: row.fromUsername,
    fromPower: row.fromPower,
    toPlayerId: row.toPlayerId,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

export const messagesRouter = Router();

messagesRouter.post(
  '/:gameId/messages',
  chatRateLimit,
  async (
    req: Request<PostGameMessagePathParams, Message | ProblemDetails, SendMessageRequest>,
    res: Response<Message | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return res.status(401).json({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        detail: 'Not logged in.',
      });
    }

    const player = await db.players.findByUserInGame({
      gameId: req.params.gameId,
      userId: user.id,
    });
    if (!player) {
      return res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'User is not a part of this game.',
      });
    }

    const checked = checkMessageText(req.body.text);
    if (!checked.ok) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: checked.problem,
      });
    }
    // Masked at write time, so the list and the live event match.
    const text = maskProfanity(checked.text);

    const message = await db.messages.create({
      gameId: req.params.gameId,
      fromPlayerId: player.id,
      text,
    });
    if (!message) {
      return res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'User is not a part of this game.',
      });
    }

    const saved = toMessage({ ...message, fromUsername: user.username, fromPower: player.power });
    broadcastPublicMessage(saved);
    return res.status(201).json(saved);
  },
);

messagesRouter.get(
  '/:gameId/messages',
  async (
    req: Request<GetGameMessagesPathParams, MessageList | ProblemDetails>,
    res: Response<MessageList | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return res.status(401).json({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        detail: 'Not logged in',
      });
    }

    const player = await db.players.findByUserInGame({
      gameId: req.params.gameId,
      userId: user.id,
    });
    if (!player) {
      return res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'User is not a part of this game',
      });
    }

    const rows = await db.messages.listPublicByGame(req.params.gameId);
    return res.status(200).json({ messages: rows.map(toMessage) });
  },
);

messagesRouter.get(
  '/:gameId/messages/dm/:participantId',
  async (
    req: Request<GetGameDmMessagesPathParams, MessageList | ProblemDetails>,
    res: Response<MessageList | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return res.status(401).json({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        detail: 'Not logged in.',
      });
    }

    const { gameId, participantId } = req.params;
    const player = await db.players.findByUserInGame({ gameId, userId: user.id });
    if (!player) {
      return res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'User is not a part of this game.',
      });
    }

    // participant is the other player in the thread
    const participant = await db.players.findInGame({ gameId, playerId: participantId });
    if (!participant) {
      return res.status(404).json({
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        detail: 'Player not found in this game.',
      });
    }

    const rows = await db.messages.listDmThread({
      gameId,
      playerId: player.id,
      otherPlayerId: participant.id,
    });
    return res.status(200).json({ messages: rows.map(toMessage) });
  },
);

messagesRouter.post(
  '/:gameId/messages/dm/:participantId',
  chatRateLimit,
  async (
    req: Request<PostGameDmMessagePathParams, Message | ProblemDetails, SendMessageRequest>,
    res: Response<Message | ProblemDetails>,
  ) => {
    const user = req.session.user;
    if (!user) {
      return res.status(401).json({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        detail: 'Not logged in.',
      });
    }

    const { gameId, participantId } = req.params;
    const player = await db.players.findByUserInGame({ gameId, userId: user.id });
    if (!player) {
      return res.status(403).json({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: 'User is not a part of this game.',
      });
    }

    // participant is the other player in the thread
    const participant = await db.players.findInGame({ gameId, playerId: participantId });
    if (!participant) {
      return res.status(404).json({
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        detail: 'Player not found in this game.',
      });
    }

    const checked = checkMessageText(req.body.text);
    if (!checked.ok) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: checked.problem,
      });
    }
    const text = maskProfanity(checked.text);

    const message = await db.messages.create({
      gameId,
      fromPlayerId: player.id,
      toPlayerId: participant.id,
      text,
    });
    if (!message) {
      // A seat left or the game was cancelled after the checks above; say which.
      const stillSeated = await db.players.findInGame({ gameId, playerId: player.id });
      return stillSeated
        ? res.status(404).json({
            type: 'about:blank',
            title: 'Not Found',
            status: 404,
            detail: 'Player not found in this game.',
          })
        : res.status(403).json({
            type: 'about:blank',
            title: 'Forbidden',
            status: 403,
            detail: 'User is not a part of this game.',
          });
    }

    const saved = toMessage({ ...message, fromUsername: user.username, fromPower: player.power });
    sendPrivateMessage(saved);
    return res.status(201).json(saved);
  },
);
