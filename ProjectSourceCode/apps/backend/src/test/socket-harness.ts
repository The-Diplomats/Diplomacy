import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ClientToServerEvents, ServerToClientEvents } from '@diplomacy/contracts';
import { type DbClient, games, users } from '@diplomacy/db';
import cors from 'cors';
import { eq } from 'drizzle-orm';
import session from 'express-session';
import { io as connectClient, type Socket } from 'socket.io-client';
import supertest from 'supertest';
import { expect } from 'vitest';

import { createApp } from '../app.js';
import { resetAuthRateLimits } from '../middleware/auth-rate-limits.js';
import { openApiErrorHandler } from '../middleware/openapi-error-handler.js';
import { createOpenApiValidator } from '../middleware/openapi-validator.js';
import { createPlayerRepository } from '../repositories/players.js';
import { initRealtime } from '../services/realtime.js';
import { createSocketServer } from '../socket.js';
import { registerAndVerify, type TestApp } from './auth-client.js';
import {
  capturedEmails,
  makeTestCredentials,
  setupTestServices,
  teardownTestServices,
} from './db.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface SignedInUser {
  cookie: string;
  userId: string;
}

/**
 * A real HTTP and Socket.IO server on a random port, with helpers that sign users in through the
 * API and seat them in games. Call `start` in `beforeAll`, `reset` in `beforeEach` and `stop` in
 * `afterAll`.
 */
export function createSocketHarness() {
  let db: DbClient;
  let app: TestApp;
  let baseUrl: string;
  let closeSocketServer: () => Promise<void>;
  let store: session.MemoryStore;
  const openSockets: ClientSocket[] = [];
  const testGameIds: string[] = [];

  async function start(): Promise<void> {
    db = setupTestServices();

    store = new session.MemoryStore();
    const sessionMiddleware = session({
      store,
      secret: 'test-secret',
      resave: false,
      saveUninitialized: false,
      cookie: { secure: true, httpOnly: true, sameSite: 'lax' },
    });
    app = createApp({
      corsMiddleware: cors({ origin: ['http://localhost'], credentials: true }),
      openApiValidator: createOpenApiValidator({ validateResponses: true }),
      openApiErrorHandler,
      sessionMiddleware,
    });

    const httpServer = createServer(app);
    const socketServer = createSocketServer(httpServer, {
      sessionMiddleware,
      origins: ['http://localhost'],
    });
    initRealtime(socketServer.io);
    closeSocketServer = socketServer.close;

    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    baseUrl = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
  }

  function reset(): void {
    capturedEmails.length = 0;
    resetAuthRateLimits();
  }

  async function stop(): Promise<void> {
    for (const socket of openSockets) {
      socket.disconnect();
    }
    await closeSocketServer();
    for (const id of testGameIds) {
      await db.delete(games).where(eq(games.id, id));
    }
    await teardownTestServices();
  }

  async function signedInUser(): Promise<SignedInUser> {
    const creds = makeTestCredentials();
    await registerAndVerify(app, creds);

    const login = await supertest(app)
      .post('/auth/login')
      .set('X-Forwarded-Proto', 'https')
      .send({ identifier: creds.email, password: creds.password });
    const setCookie = login.headers['set-cookie'] as unknown as string[];
    const cookie = setCookie.find((value) => value.startsWith('connect.sid='))?.split(';')[0];
    if (!cookie) {
      throw new Error('Login did not return a session cookie');
    }

    const me = await supertest(app)
      .get('/auth/me')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', cookie);
    return { cookie, userId: me.body.id as string };
  }

  // A verified user who never signs in, for seats nobody acts from; saves the login rate limit.
  async function registeredUserId(): Promise<string> {
    const creds = makeTestCredentials();
    await registerAndVerify(app, creds);
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, creds.email.toLowerCase()));
    if (!user) {
      throw new Error('Registered user not found');
    }
    return user.id;
  }

  /** Deletes the session behind a cookie, as an expiry would, leaving its sockets connected. */
  function expireSession(cookie: string): Promise<void> {
    const value = decodeURIComponent(cookie.split('=')[1] ?? '');
    const sessionId = value.slice(2, value.lastIndexOf('.'));
    return new Promise((resolve) => store.destroy(sessionId, () => resolve()));
  }

  async function createTestGame(createdByUserId?: string): Promise<string> {
    const [game] = await db
      .insert(games)
      .values({ name: `test_${randomUUID().slice(0, 8)}`, createdByUserId })
      .returning({ id: games.id });
    if (!game) {
      throw new Error('Failed to create test game');
    }
    testGameIds.push(game.id);
    return game.id;
  }

  async function createPrivateGame(
    cookie: string,
  ): Promise<{ gameId: string; inviteCode: string }> {
    const res = await supertest(app)
      .post('/games')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', cookie)
      .send({ name: `test_${randomUUID().slice(0, 8)}`, private: true });
    expect(res.status).toBe(201);
    const game = res.body as { id: string; inviteCode: string };
    testGameIds.push(game.id);
    return { gameId: game.id, inviteCode: game.inviteCode };
  }

  async function seatPlayer(gameId: string, userId: string): Promise<string> {
    const row = await createPlayerRepository(db).addSeat({ gameId, userId });
    if (!row) {
      throw new Error('Failed to seat the test user');
    }
    return row.id;
  }

  function connect(cookie?: string): Promise<ClientSocket> {
    const socket: ClientSocket = connectClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      extraHeaders: cookie ? { Cookie: cookie } : {},
    });
    openSockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', reject);
    });
  }

  /** Calls the API as the signed-in user and checks the status. */
  async function send(
    cookie: string,
    method: 'post' | 'delete',
    path: string,
    status: number,
    body?: object,
  ): Promise<void> {
    const request = supertest(app)
      [method](path)
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', cookie);
    const res = body === undefined ? await request : await request.send(body);
    expect(res.status).toBe(status);
  }

  return {
    db: () => db,
    start,
    reset,
    stop,
    signedInUser,
    registeredUserId,
    expireSession,
    createTestGame,
    createPrivateGame,
    seatPlayer,
    connect,
    send,
  };
}

export function join(socket: ClientSocket, gameId: unknown): Promise<{ ok: boolean }> {
  return new Promise((resolve) => {
    socket.emit('game:join', { gameId } as { gameId: string }, resolve);
  });
}

// The server writes to one socket in order, so once the pong arrives every earlier event has too.
export function roundTrip(socket: ClientSocket): Promise<void> {
  return new Promise((resolve) => {
    socket.once('health:pong', () => resolve());
    socket.emit('health:ping');
  });
}
