import {
  type CreateGameRequest,
  type Game,
  type GameDetail,
  type GameList,
  getGames as getGamesRequest,
  type GetGamesQueryParams,
  postGameJoin as postGameJoinRequest,
  postGameJoinByCode as postGameJoinByCodeRequest,
  postGames as postGamesRequest,
} from '@diplomacy/contracts';

import { apiClient } from '../../api/client';

export function listGames(params: GetGamesQueryParams, signal?: AbortSignal): Promise<GameList> {
  return getGamesRequest(params, { client: apiClient, signal });
}

export function createGame(body: CreateGameRequest): Promise<Game> {
  return postGamesRequest(body, { client: apiClient });
}

export function joinGame(gameId: string): Promise<GameDetail> {
  return postGameJoinRequest(gameId, {}, { client: apiClient });
}

export function joinGameByCode(inviteCode: string): Promise<GameDetail> {
  return postGameJoinByCodeRequest({ inviteCode }, { client: apiClient });
}
