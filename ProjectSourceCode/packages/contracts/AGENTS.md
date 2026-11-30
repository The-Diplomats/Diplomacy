# AGENTS.md — packages/contracts

OpenAPI 3.1 spec + Kubb-generated TanStack Query client + hand-written Socket.IO event types. The spec is the API
contract that both backend (via `express-openapi-validator`) and frontend (via Kubb hooks) are driven from. Read
`ProjectSourceCode/AGENTS.md` for monorepo rules first.

## Layout

```
packages/contracts/
├── api/
│   └── public/
│       ├── openapi.yaml                # entry: info, servers, tags, paths as $refs
│       ├── openapi.bundled.yaml        # gitignored; `pnpm bundle` flattens the split into this
│       ├── paths/
│       │   ├── health.yaml             # Health-tagged paths
│       │   ├── auth.yaml               # Auth-tagged paths (session, register, password-reset, OAuth)
│       │   ├── games.yaml              # Games-tagged paths
│       │   ├── phases.yaml             # Phases + Orders + Ready paths (all under /games/{gameId}/phases/*)
│       │   └── messages.yaml           # Messages-tagged paths
│       └── components/
│           ├── schemas/
│           │   ├── common.yaml         # ProblemDetails, Power, HealthStatus (shared / cross-tag)
│           │   ├── auth.yaml           # User + auth request bodies + OAuthLoginResponse
│           │   ├── games.yaml          # Game, GameList, GamePlayer, GameDetail, GameStatus, Create/Join/DrawVote
│           │   ├── phases.yaml         # Phase, PhaseType, Order, OrderInput, OrderAction, SubmitOrdersRequest, ReadinessStatus
│           │   └── messages.yaml       # Message, MessageList, SendMessageRequest
│           └── parameters/
│               └── common.yaml         # GameId, Limit, Cursor
├── scripts/
│   └── compat.ts               # `pnpm compat`: local run of the CI breaking-change check
├── src/
│   ├── generated/              # Kubb output; gitignored, regenerated at build time; never hand-edit
│   ├── sockets/
│   │   ├── events.ts           # hand-written Socket.IO event types
│   │   └── rooms.ts            # room names shared by the backend and the worker's emitter
│   ├── messages.ts             # chat text rules shared by the message routes and AI turns
│   ├── chat-filter.ts          # maskProfanity for all chat; own entry point, kept out of the frontend bundle
│   ├── spec.ts                 # loads the bundled spec for express-openapi-validator
│   └── index.ts                # re-exports generated types, socket events, rooms and chat rules
├── kubb.config.ts              # codegen config (consumes openapi.bundled.yaml)
└── redocly.yaml                # spec lint config (targets the source entry openapi.yaml)
```

`pnpm bundle` runs `redocly bundle api/public/openapi.yaml -o api/public/openapi.bundled.yaml`, producing the flat
single-file spec that Kubb and `express-openapi-validator` consume. It runs automatically as part of `pnpm generate` /
`pnpm build`.

## Adding an endpoint

The authoring workflow is strictly spec-first.

1. **Edit the appropriate `paths/<tag>.yaml`** for the path, and add schemas to the appropriate grouped file under
   `components/schemas/`. The entry `openapi.yaml` only changes when you add a brand-new path (append a `$ref` entry) or
   a new tag.
   - Add the path to the matching tag's file under `paths/` using OpenAPI path-template syntax (`/games/{id}`). Internal
     `$ref`s point at grouped schema files, e.g. `$ref: ../components/schemas/games.yaml#/Game` or
     `$ref: ../components/schemas/common.yaml#/ProblemDetails`.
   - Add new schemas inside the matching group file under `components/schemas/`. Each group file's top-level content is
     a map of `SchemaName -> schema object`; same-file sibling refs use `$ref: '#/SchemaName'`, cross-file refs use
     `$ref: ./common.yaml#/SchemaName`. Keep `additionalProperties: false` and explicit `required:` lists.
   - A schema used by only one tag's endpoints belongs in that tag's file. A schema shared across multiple tags (or a
     generic concept like `ProblemDetails` or a domain-wide enum) belongs in `common.yaml`.
   - If you add a tag, also list it under `tags:` in the entry `openapi.yaml`.
2. **Pick a stable `operationId`** — becomes the function + hook name in the Kubb output (`listGames` → `listGames()` +
   `useListGames()`). Prefer verbs: `listGames`, `createGame`, `getGame`, `updateOrders`.
3. **Regenerate the client**: `pnpm --filter @diplomacy/contracts build`. Writes TS types + fns + hooks to
   `src/generated/`.
4. **Commit the spec change** (the regenerated output under `src/generated/` is gitignored — don't try to add it).
   Reviewers audit intent from the YAML diff; consumers regenerate locally via
   `pnpm --filter @diplomacy/contracts build`.
5. **Backend handler + frontend hook** both now typecheck against the same contract. See `apps/backend/AGENTS.md` for
   the handler side and `apps/frontend/AGENTS.md` for the client side.

## Spec conventions

- **Spec paths are API-surface-root-relative.** The `express-openapi-validator` runs on the API surface at its root —
  spec paths start with `/health`, `/auth/...`, `/games/...`. The `/api` prefix is a **frontend** convention:
  `apiClient` defaults to `BASE_URL = /api`, and in local dev the Vite proxy strips `/api` before forwarding to the
  backend. In cloud, the frontend hits `api.<env>.diplomacy.gg/...` directly with no prefix. Don't write `/api/foo` into
  the spec.
- **Schemas close by default.** Every object schema uses `additionalProperties: false` and an explicit `required:` list.
  Open schemas leak accidentally-included fields.
- **Error responses use `ProblemDetails`** (RFC 7807 shape): `{ title, status, detail }`. One component schema,
  referenced from every non-2xx response.
- **Enumeration-safe endpoints return 202** with no body (`register`, `register/resend`, `password-reset`). The response
  shape is identical regardless of the account state; don't branch on it. See `apps/backend/AGENTS.md` for the
  auth-specific rationale.
- **Describe `summary` + `description` in English.** They show up in the generated docs; don't leave them blank.

## Breaking changes

- **The `compat-check.yml` workflow runs `oasdiff`** on every PR that touches `api/**`. Breaking changes fail the check
  without the `breaking-change-approved` PR label.
- **Run it locally before pushing:** `pnpm --filter @diplomacy/contracts compat [base-ref]` (default `origin/main`;
  fetch first). Same bundling and oasdiff version as CI; needs Docker. Exit 1 means error-level breaking changes.
  `OASDIFF_IMAGE` in `scripts/compat.ts` and the `oasdiff-action` pin in the workflow must move together.
- **What counts as breaking:** removing paths / operations / required fields, adding required request fields, changing
  response shapes, tightening validation (e.g., adding `minLength` where none existed), removing enum values.
- **If the change is intentionally breaking**, apply the `breaking-change-approved` label. PR description should name
  the callers that will need updates.
- **Pre-release (nobody deployed yet) is a legitimate reason to break freely** — we did this during Session A. Just be
  honest about it in the PR body.

## Socket.IO event types

- **Hand-written in `src/sockets/events.ts`.** OpenAPI doesn't cover WebSocket events; we type them manually.
- **One interface per direction**: `ServerToClientEvents` + `ClientToServerEvents`. Both backend and frontend import
  them.
- **Payload shapes should re-use schema types from the generated OpenAPI output when relevant** (e.g., `phase:resolved`
  includes a board state that matches the REST `GET /games/:id/phases/current` response).

## Kubb configuration

- **Config lives at `kubb.config.ts`** at the package root.
- **Generators used**: `@kubb/plugin-oas`, `@kubb/plugin-ts` (types), `@kubb/plugin-client` (fetch fn),
  `@kubb/plugin-react-query` (TanStack Query hooks).
- **Don't add custom plugins** without discussion — Kubb's plugin order matters and misconfiguration often produces
  output that compiles but diverges from the spec at runtime.
- **Generated code is gitignored** (`src/generated/`); it's a build-time artifact, not a reviewable diff.
  `pnpm --filter @diplomacy/contracts build` regenerates it. The intent of each spec change is audited via the YAML
  diff; the compile-time surface is enforced by consumers' `tsc` runs in CI.

## Redocly lint

- **`redocly lint`** runs in CI (and locally via `pnpm --filter @diplomacy/contracts lint`).
- **`redocly.yaml`** sets the rule set. Default: `recommended` with a few relaxations we agreed on.
- **Lint violations block the build.** Fix the spec, don't disable the rule.

## Versioning + release

- **The package itself is scoped `@diplomacy/contracts`** and bumps alongside the rest of the monorepo via
  release-please. No independent versioning.
- **The OpenAPI `info.version` is manually bumped** in the spec when we tag a release with API changes. Doesn't need to
  match the npm version 1:1; it's for documentation purposes.

## What not to do

- Don't hand-edit `src/generated/`. It's gitignored and rewritten on every `pnpm --filter @diplomacy/contracts build`.
- Don't add OpenAPI entries for non-HTTP surfaces (like `/socket.io/*`). WebSocket events are typed by hand in
  `src/sockets/events.ts`; the OpenAPI spec is HTTP-only.
- Don't skip `additionalProperties: false`. Open schemas leak fields the backend didn't intend to expose.
- Don't use inline schemas for anything referenced more than once. Pull into `components.schemas:` so a future rename
  doesn't require editing every operation.
- Don't break the contract silently: if the change is breaking, apply the `breaking-change-approved` label;
  `compat-check.yml` will flag it anyway.
- Don't add a `GET /__debug` or `/admin/*` to the public spec. Admin routes live on the `admin` surface; see
  `apps/backend/AGENTS.md`.
- Don't hand-edit `api/public/openapi.bundled.yaml`. It's gitignored and rewritten on every `pnpm bundle` (which runs
  automatically inside `pnpm generate` and `pnpm build`). Edit the split source files instead.
