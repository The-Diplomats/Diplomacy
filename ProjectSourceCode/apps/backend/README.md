# backend

Express 5 HTTP API + Socket.IO WebSocket server.

## Local setup

Before running `pnpm dev`, create a local `.env`:

```sh
cp .env.example .env
# edit DATABASE_URL, SESSION_SECRET, and FRONTEND_ORIGINS
```

The dev script loads `.env` strictly: missing required variables cause startup failure with a clear error. Cloud
environments set env vars via the container runtime config, not from `.env`.

### Required env vars

- `DATABASE_URL`: Postgres connection string (session store + application data)
- `SESSION_SECRET`: cookie signing secret
- `FRONTEND_ORIGINS`: comma-separated list of allowed origins (CORS + Socket.IO)
- `EMAIL_FROM`: sender address for transactional email (e.g. `no-reply@diplomacy.gg`)
- `APP_URL`: base URL of the frontend app, used to build email links (e.g. `http://localhost:5173` in dev)

### Optional env vars

- `REDIS_URL`: enables the Socket.IO Redis adapter. Without it, the in-memory adapter is used.
- `COOKIE_DOMAIN`: session cookie domain. Leave unset in every environment, cloud included: the cookie is then host-only
  on the API host, so one environment's session never reaches another's subdomains.
- `RESEND_API_KEY`: Resend API key for sending transactional email. Without it, emails are logged to the console instead
  of delivered.
- `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID` + `MICROSOFT_CLIENT_SECRET`: enable OAuth sign-in
  per provider. Each pair must be set together. Provider registration steps are in `.env.example`.
- `API_PUBLIC_URL`: public base URL of the API surface, used to build the OAuth redirect URI. Required when any OAuth
  provider is configured (`http://localhost:5173/api` locally, `https://api.<env>.diplomacy.gg` in cloud).
- `SIGNUP_MODE` (`open` default, or `invite`) + `SIGNUP_ALLOWLIST`: in invite mode only the listed emails can create an
  account, by password or first OAuth sign-in. The list is comma-separated and matched exactly. Existing accounts always
  sign in.
- `MAINTENANCE_MODE` (`false` default): `true` returns 503 with `Retry-After` for every API request except `/health` and
  refuses Socket.IO connections. The admin surface stays up.
- `PORT` (default 3001), `LOG_LEVEL` (default info), `NODE_ENV` (default development)

## Scripts

- `pnpm --filter backend dev`: hot-reload dev server (tsx watch)
- `pnpm --filter backend test`: Vitest + supertest
- `pnpm --filter backend... build`: compile backend + its workspace deps in dep order
- `pnpm --filter backend start`: run compiled dist/index.js
- `pnpm --filter backend seed`: insert the dev teammate accounts (auto-run by `docker compose up` via the `seeder`
  service; credentials documented in the monorepo README)
- `pnpm --filter backend seed:scenario <name>`: upsert a named E2E world from `src/scripts/scenarios/` into
  `DATABASE_URL`. `e2e-auth` and `e2e-game` (the e2e users plus an active game) need `E2E_USER_PASSWORD`, `canary` needs
  `CANARY_PASSWORD` (both at least 16 characters)

## Testing

Tests are integration tests: they hit a real Postgres via `DATABASE_URL`, go through the full Express stack, and
generate unique data per test so they run in parallel safely.

Run them with `pnpm test:integration` from the repo root. It starts `docker-compose.test.yaml` (a throwaway Postgres and
Redis on ports 5433 and 6380, held in memory), migrates, runs the backend and worker tests against it, and tears it
down, even when tests fail. Extra arguments go to Vitest, e.g. `pnpm test:integration src/routes/api/games`. The dev
database never sees test rows, and the dev stack doesn't need to be up. CI uses its own service containers.

`pnpm --filter backend test` still works on its own against whatever `DATABASE_URL` points at, migrated first. Tests
never truncate, so their rows stay in that database; point it at the dev database and they pile up there. Prefer
`pnpm test:integration`, or a database of its own for direct runs.

For writing tests, use the helpers in `src/test/db.ts`:

- `setupTestServices()` in `beforeAll` wires the service singletons against the real DB.
- `teardownTestServices()` in `afterAll` closes the pool.
- `makeTestCredentials()` returns fresh unique credentials each call. Use twice for tests needing two distinct users;
  reuse specific fields for duplicate-detection tests.

## Surfaces

Requests are classified by hostname into one of three surfaces:

- `api.diplomacy.gg` (prod) / `api.stage.diplomacy.gg` / `api.dev.diplomacy.gg`: HTTP routes + Socket.IO upgrades
- `admin.diplomacy.gg` (prod) / `admin.stage.diplomacy.gg` / `admin.dev.diplomacy.gg`: admin router
- `localhost`, `127.0.0.1`: dev surface, serves both api and admin routes

Unknown hosts return 404 at the first middleware. The classifier lives in `src/surface.ts`.

Admin access is gated by an email allowlist in `src/middleware/require-admin.ts`.

## Routes

Full API contract at `packages/contracts/api/public/openapi.yaml`.

### api surface

- `GET /health`: service health status
- `GET /auth/me`: current session user, 401 if not authenticated

### admin surface

- `GET /queues`: 403 for non-admins, 503 otherwise

## Adding an api endpoint

Contract-first. Example: `GET /games`.

1. Edit `packages/contracts/api/public/openapi.yaml`. The file already has top-level `tags:`, `paths:`, and
   `components.schemas:` sections. Append to each (don't replace):
   ```yaml
   tags:
     # ... existing tags (Health, Auth) ...
     - name: Games
       description: Game lifecycle

   paths:
     # ... existing paths (/health, /auth/me) ...
     /games:
       get:
         operationId: listGames # becomes useListGames hook + listGames fn in generated client
         tags: [Games]
         summary: List games
         responses:
           '200':
             description: OK
             content:
               application/json:
                 schema:
                   $ref: '#/components/schemas/GamesList'

   components:
     schemas:
       # ... existing schemas (HealthStatus, User, ProblemDetails) ...
       GamesList:
         type: object
         required: [games]
         additionalProperties: false
         properties:
           games:
             type: array
             items:
               $ref: '#/components/schemas/Game'
       Game:
         type: object
         required: [id, name]
         additionalProperties: false
         properties:
           id:
             type: string
             format: uuid
           name:
             type: string
   ```
2. Regenerate the typed client and parsed spec:
   ```sh
   pnpm --filter @diplomacy/contracts build
   ```
3. Create the handler at `src/routes/api/games.ts`:
   ```ts
   import type { GamesList } from '@diplomacy/contracts';
   import { type Request, type Response, Router } from 'express';

   export const gamesRouter = Router();

   gamesRouter.get('/', (_req: Request, res: Response<GamesList>) => {
     res.json({ games: [] });
   });
   ```
4. Mount in `src/routes/api/index.ts`:
   ```ts
   import { gamesRouter } from './games.js';
   // inside createApiSurface:
   api.use('/games', gamesRouter);
   ```
5. Add a test in `src/app.test.ts`.

`src/app.ts` is not touched for route additions. Request validation and response typing come from the OpenAPI spec via
`express-openapi-validator` and the generated `@diplomacy/contracts` types.

## Sockets

Socket.IO mounted at `/socket.io/` on the api surface. Event types sourced from `@diplomacy/contracts`.

The HTTP session middleware is attached to the WebSocket handshake via `io.engine.use(sessionMiddleware)`, so
`socket.request.session` matches `req.session` from HTTP handlers.

Transport: WebSocket only. Polling fallback is disabled so the backend can run multi-replica behind the Redis adapter
without sticky sessions.

### Events

- `health:ping` (client -> server): no payload
- `health:pong` (server -> client): `{ timestamp: number }`

### Redis adapter

With `REDIS_URL` set, Socket.IO uses the Redis adapter for cross-process broadcast. Without it, the in-memory adapter is
used and broadcasts stay within a single Node process.
