import type {
  GetGameDmMessagesPathParams,
  GetGameMessagesPathParams,
  Message,
  MessageList,
  PostGameDmMessagePathParams,
  PostGameMessagePathParams,
  ProblemDetails,
  SendMessageRequest,
} from '@diplomacy/contracts';
import { type Request, type Response, Router } from 'express';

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

    const text = req.body.text.trim();
    if (text.length === 0) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Message cannot be empty.',
      });
    }
    // Postgres text can't store a NUL character; without this check the insert fails with a 500.
    if (text.includes('\u0000')) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Message contains an invalid character.',
      });
    }

    const message = await db.messages.create({
      gameId: req.params.gameId,
      fromPlayerId: player.id,
      text,
    });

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

    const text = req.body.text.trim();
    if (text.length === 0) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Message cannot be empty.',
      });
    }
    // Postgres text can't store a NUL character; without this check the insert fails with a 500.
    if (text.includes('\u0000')) {
      return res.status(400).json({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Message contains an invalid character.',
      });
    }

    const message = await db.messages.create({
      gameId,
      fromPlayerId: player.id,
      toPlayerId: participant.id,
      text,
    });

    const saved = toMessage({ ...message, fromUsername: user.username, fromPower: player.power });
    sendPrivateMessage(saved);
    return res.status(201).json(saved);
  },
);
