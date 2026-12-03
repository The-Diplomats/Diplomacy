import {
  deleteGame as deleteGameRequest,
  deletePhaseReady as deletePhaseReadyRequest,
  type GameDetail,
  getCurrentLegalOrders as getCurrentLegalOrdersRequest,
  getCurrentOrders as getCurrentOrdersRequest,
  getCurrentPhase as getCurrentPhaseRequest,
  getGameById as getGameByIdRequest,
  getGameDmMessages as getGameDmMessagesRequest,
  getGameMessages as getGameMessagesRequest,
  getGamePhases as getGamePhasesRequest,
  getGamePlayers as getGamePlayersRequest,
  getResolvedPhase as getResolvedPhaseRequest,
  type Message,
  type Order,
  type OrderInput,
  type Phase,
  type PhaseHistoryList,
  type Player,
  postGameDmMessage as postGameDmMessageRequest,
  postGameLeave as postGameLeaveRequest,
  postGameMessage as postGameMessageRequest,
  postGameStart as postGameStartRequest,
  postPhaseReady as postPhaseReadyRequest,
  postPhaseSkipGrace as postPhaseSkipGraceRequest,
  putPhaseOrders as putPhaseOrdersRequest,
  type ReadinessStatus,
  type ResolvedPhase,
} from '@diplomacy/contracts';

import { apiClient } from '../../api/client';

export function getGame(gameId: string, signal?: AbortSignal): Promise<GameDetail> {
  return getGameByIdRequest(gameId, { client: apiClient, signal });
}

export function getCurrentPhase(gameId: string, signal?: AbortSignal): Promise<Phase> {
  return getCurrentPhaseRequest(gameId, { client: apiClient, signal });
}

export function getPhaseHistory(
  gameId: string,
  params: { limit: number; cursor?: string },
  signal?: AbortSignal,
): Promise<PhaseHistoryList> {
  return getGamePhasesRequest(gameId, params, { client: apiClient, signal });
}

export function getResolvedPhase(
  gameId: string,
  phaseId: string,
  signal?: AbortSignal,
): Promise<ResolvedPhase> {
  return getResolvedPhaseRequest(gameId, phaseId, { client: apiClient, signal });
}

export function getMyOrders(gameId: string, signal?: AbortSignal): Promise<Order[]> {
  return getCurrentOrdersRequest(gameId, { client: apiClient, signal });
}

export async function getLegalOrders(gameId: string, signal?: AbortSignal): Promise<OrderInput[]> {
  const response = await getCurrentLegalOrdersRequest(gameId, { client: apiClient, signal });
  return response.orders;
}

export function saveOrders(
  gameId: string,
  phaseId: string,
  orders: OrderInput[],
): Promise<Order[]> {
  return putPhaseOrdersRequest(gameId, phaseId, { orders }, { client: apiClient });
}

export function setReady(
  gameId: string,
  phaseId: string,
  ready: boolean,
): Promise<ReadinessStatus> {
  return ready
    ? postPhaseReadyRequest(gameId, phaseId, { client: apiClient })
    : deletePhaseReadyRequest(gameId, phaseId, { client: apiClient });
}

export function skipGrace(gameId: string, phaseId: string): Promise<ReadinessStatus> {
  return postPhaseSkipGraceRequest(gameId, phaseId, { client: apiClient });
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
