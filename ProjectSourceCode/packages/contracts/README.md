# @diplomacy/contracts

OpenAPI 3.1 spec + Kubb-generated typed client + Socket.IO event types.

## Usage

```ts
import { useGetHealth, type HealthStatus } from '@diplomacy/contracts';
import type { ServerToClientEvents, ClientToServerEvents } from '@diplomacy/contracts';
```

## Structure

- `api/public/openapi.yaml`: spec source of truth
- `src/generated/`: Kubb-generated client + hooks + types (gitignored, run `pnpm generate`)
- `src/sockets/events.ts`: hand-written Socket.IO event types
- `src/sockets/rooms.ts`: room names shared by the backend and the worker's emitter
- `src/messages.ts`: chat text rules (`checkMessageText`) shared by the message routes and AI turns
- `src/chat-filter.ts`: `maskProfanity` for every chat message, on its own entry point
  (`@diplomacy/contracts/chat-filter`) so the frontend doesn't bundle the word list

## Workflow

Edit the spec, then `pnpm --filter @diplomacy/contracts run generate`. (The generate step also runs automatically before
`build` and `typecheck`.)

Before pushing a spec change:

```sh
pnpm --filter @diplomacy/contracts lint     # redocly lint, same as CI
pnpm --filter @diplomacy/contracts compat   # breaking changes vs origin/main via oasdiff (needs Docker)
```
