import {
  deleteGame as deleteGameRequest,
  type GameDetail,
  getCurrentPhase as getCurrentPhaseRequest,
  getGameById as getGameByIdRequest,
  getGameDmMessages as getGameDmMessagesRequest,
  getGameMessages as getGameMessagesRequest,
  getGamePlayers as getGamePlayersRequest,
  type Message,
  type Phase,
  type Player,
  postGameDmMessage as postGameDmMessageRequest,
  postGameLeave as postGameLeaveRequest,
  postGameMessage as postGameMessageRequest,
  postGameStart as postGameStartRequest,
} from '@diplomacy/contracts';

import { apiClient } from '../../api/client';

export function getGame(gameId: string, signal?: AbortSignal): Promise<GameDetail> {
  return getGameByIdRequest(gameId, { client: apiClient, signal });
}

export function getCurrentPhase(gameId: string, signal?: AbortSignal): Promise<Phase> {
  return getCurrentPhaseRequest(gameId, { client: apiClient, signal });
}

export function startGame(gameId: string): Promise<GameDetail> {
  return postGameStartRequest(gameId, { client: apiClient });
}

export async function leaveGame(gameId: string): Promise<void> {
  await postGameLeaveRequest(gameId, { client: apiClient });
}

export async function cancelGame(gameId: string): Promise<void> {
  await deleteGameRequest(gameId, { client: apiClient });
}

export async function getGameMessages(gameId: string, signal?: AbortSignal): Promise<Message[]> {
  const response = await getGameMessagesRequest(gameId, { client: apiClient, signal });
  return response.messages;
}

export function postGameMessage(gameId: string, text: string): Promise<Message> {
  return postGameMessageRequest(gameId, { text }, { client: apiClient });
}

export async function getGamePlayers(gameId: string, signal?: AbortSignal): Promise<Player[]> {
  const response = await getGamePlayersRequest(gameId, {
    client: apiClient,
    signal,
  });
  return response.players;
}

export async function getDmThread(
  gameId: string,
  participantId: string,
  signal?: AbortSignal,
): Promise<Message[]> {
  const response = await getGameDmMessagesRequest(gameId, participantId, {
    client: apiClient,
    signal,
  });
  return response.messages;
}

export function postDm(gameId: string, participantId: string, text: string): Promise<Message> {
  return postGameDmMessageRequest(gameId, participantId, { text }, { client: apiClient });
}
