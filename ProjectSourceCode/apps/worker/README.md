# worker

Diplomacy background job consumer. Listens on the `notifications`, `ai-turns` and `phase-clock` BullMQ queues,
dispatches jobs to handlers, and broadcasts socket events via `@socket.io/redis-emitter` to the backend's connected
clients.

## Local setup

Before running `pnpm dev`, create a local `.env`:

```sh
cp .env.example .env
# edit REDIS_URL if your Redis isn't at the default
```

The dev script loads `.env` strictly: missing `REDIS_URL` or `DATABASE_URL` causes startup failure.

### Required env vars

- `REDIS_URL`: BullMQ queue connection + Socket.IO redis-emitter publishing. Both use the same Redis instance.
- `DATABASE_URL`: Postgres, for phase resolution. In the cloud this is the same pooled URL the backend uses.

### Optional env vars

- `LOG_LEVEL` (default info), `NODE_ENV` (default development)
- `MOCK_AI=true`: LLM answers come from `packages/ai/fixtures/llm/`. Refused when `NODE_ENV=production`.
- `LLM_API_KEY` + `LLM_DAILY_TOKEN_BUDGET` (tokens per UTC day across replicas): a real model. A free key from
  console.groq.com matches the cloud setup. `LLM_BASE_URL` and `LLM_MODEL` switch host or model; for Ollama, use
  `http://localhost:11434/v1` (any key value).

With neither, AI turns are disabled and the worker logs a warning.

## Scripts

- `pnpm --filter worker dev`: hot-reload dev server (tsx watch)
- `pnpm --filter worker test`: Vitest, loading `.env`. The phase-clock tests need Postgres (migrated) and Redis; run
  them with `pnpm test:integration` from the repo root, which brings up a throwaway pair and tears it down.
- `pnpm --filter worker... build`: compile worker + its workspace deps in dep order
- `pnpm --filter worker start`: run compiled dist/index.js
- `pnpm --filter worker ai:smoke`: one structured LLM call through the worker's AI setup and `.env` settings (live calls
  count against the daily budget, so Redis must be up); logs latency and token usage

## Queues

Consumes jobs from the `notifications`, `ai-turns` and `phase-clock` queues defined in `@diplomacy/queues`.

### Job types

- `broadcast` (`notifications`): emits a typed Socket.IO event to all connected clients via `@socket.io/redis-emitter`.
  Event name and payload are typed against `ServerToClientEvents` from `@diplomacy/contracts`.
- `ai-take-turn` (`ai-turns`): one AI power's turn in one phase, queued when the phase opens and run after a random 1 to
  10 minutes; a deadline less than 15 minutes away shortens that delay, down to none. Reads the board, last phase, the
  AI's notes and the chat it can see, offers the LLM the power's legal orders (the same list the UI shows a human; the
  answer schema allows nothing else), checks the chosen set with `validateOrders` and sends rejected ones back with the
  reasons (3 attempts). Commits the orders, notes and up to 3 chat messages (public or to any power, through the
  players' text rules; a public one naming its own target is dropped) with the AI marked ready, emits `ready:changed`
  and the messages, and swaps the phase-clock job when that changes the trigger. With no usable answer, AI disabled or
  the daily token budget used up, it commits no orders and the phase defaults stand in. An unreachable database or Redis
  is retried until it is back, the same backoff as `resolve-phase`. One job at a time; a provider 429 pauses the queue
  for its `retry-after` and requeues the job without using an attempt.
- `resolve-phase` (`phase-clock`): resolves one phase under its row lock. Drops a job whose generation is stale, delays
  a deadline job that fired early, fills in default orders, adjudicates, counts missed phases (3 in a row lock a human
  seat; sending orders or being ready resets the count), then either ends the game (solo win, or fewer than 2 unlocked
  humans) or opens the next phase, arms its trigger and queues its AI turns. Emits `phase:resolved`, `cd:changed` and
  `game:ended` to the game room. An unreachable database or Redis is retried until it is back; any other error stops the
  job after 5 attempts. Backoff starts at 5 s and doubles up to 5 minutes, with jitter.
- `reconcile-phases` (`phase-clock`): arms the job of every phase still open 5 minutes past its deadline that has none,
  in pages of 500 until none are left. Runs daily, at worker startup, and after the worker's Redis connection comes
  back. Stuck phases: `platform/runbooks/phase-clock.md`.

## Adding a new broadcast event

When a producer just needs to tell connected clients "this happened," reuse the existing `broadcast` job type and add
the new event name to the contract. No handler changes needed.

Example: `chat:received` to notify a game's players when a chat message arrives.

1. In `packages/contracts/src/sockets/events.ts`, add the event to `ServerToClientEvents`:

   ```ts
   export interface ServerToClientEvents {
     'health:pong': (payload: { timestamp: number }) => void;
     'health:tick': (payload: { at: number }) => void;
     'chat:received': (payload: { gameId: string; from: string; text: string }) => void;
   }
   ```

2. Rebuild contracts so the type reaches consumers:

   ```sh
   pnpm --filter @diplomacy/contracts build
   ```

3. From the producer (e.g., backend chat handler), call `addBroadcast` with the typed event + payload:

   ```ts
   import { addBroadcast } from '@diplomacy/queues';
   await addBroadcast(queue, 'chat:received', { gameId, from, text });
   ```

   TypeScript narrows the payload shape to match the event's declared parameter type. Wrong event name or payload shape
   fails at compile time.

The existing `broadcast` handler receives the job, calls `emitter.emit(event, payload)`, and connected clients see the
typed event via Socket.IO.

## Adding a new job type (not just a broadcast)

When a job needs to do work beyond broadcasting (DB writes, state transitions, external calls, chained enqueues), add a
new job type with its own handler.

Example: `draw-tally` counts a game's draw votes, writes the result to Postgres, then broadcasts.

1. In `@diplomacy/queues`, define the payload and an `addDrawTally` helper:

   ```ts
   // packages/queues/src/notifications.ts (or a new file if the job grows)
   export interface DrawTallyPayload {
     gameId: string;
   }

   export async function addDrawTally(queue: Queue, data: DrawTallyPayload) {
     return queue.add('draw-tally', data);
   }
   ```

2. Create a handler at `src/handlers/draw-tally.ts` as a factory that takes its own dependencies (DB client, emitter,
   etc.):

   ```ts
   export function createDrawTallyHandler(deps: { emitter: DiplomacyEmitter; db: DbClient }) {
     return async function handleDrawTally(job: Job<DrawTallyPayload>) {
       const ended = await tallyDrawVotes(deps.db, job.data.gameId);
       deps.emitter.to(gameRoom(job.data.gameId)).emit('game:ended', ended);
     };
   }
   ```

3. Wire the handler in `src/worker.ts`'s dispatch under a new case:

   ```ts
   if (job.name === 'draw-tally') {
     return options.handleDrawTally(job as Job<DrawTallyPayload>);
   }
   ```

4. Instantiate in `src/index.ts` with its dependencies and pass to `createWorker`.

5. Add integration test coverage at `src/handlers/draw-tally.test.ts` using the same real-Redis pattern as
   `broadcast.test.ts`.

Pick the broadcast approach whenever possible: it's cheaper and keeps the queue's job-type surface small. Reach for a
new job type when the work isn't just an emit.

## Redis connections

The worker opens two separate Redis connections to the same instance:

- **BullMQ connection**: `maxRetriesPerRequest: null` per BullMQ's documented requirement so connection-level failures
  surface for reconnection.
- **Command connection**: standard ioredis defaults; publishes socket events via Redis pub/sub and keeps the daily LLM
  token count.

The Socket.IO server (backend process) listens to the same Redis via its Redis adapter, so emitter publishes reach
connected clients across processes.
