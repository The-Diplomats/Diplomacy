# AGENTS.md — apps/frontend

React 19 + Vite + React Router 7 + TanStack Query + Tailwind v4 + shadcn/ui on Base UI. Read
`ProjectSourceCode/AGENTS.md` for monorepo rules first; this file covers frontend-specific patterns.

## Directory layout

```
src/
├── App.tsx                 # Router + MapBackdrop + global providers
├── main.tsx                # QueryClientProvider, MSW bootstrap
├── api/
│   ├── client.ts           # shared fetch wrapper + ApiError (do NOT put endpoints here)
│   └── socket.ts           # Socket.IO client factory
├── features/
│   ├── auth/               # AuthPanel, AuthGate, forms, useSession + mutation hooks, api.ts
│   ├── game/               # GamePage (loads the game), GameBoard, hud/, waiting-room/, chat/, socket/
│   ├── lobby/              # LobbyPage
│   ├── map/                # MapBackdrop (shared SVG board)
│   └── rules/              # Rules page
├── components/
│   ├── ui/                 # shadcn components (owned, editable)
│   └── Themed.tsx          # app theme wrapper
└── lib/                    # tiny shared utilities
```

**Feature folders own their own `api.ts` + hooks + components + tests.** Shared infrastructure stays in `api/client.ts`,
`components/ui/`, `lib/`.

## shadcn/ui is Base UI, not Radix

shadcn migrated to Base UI in late 2025. Several APIs are different from Radix tutorials:

- **No `asChild` on Triggers.** Don't do `<DropdownMenu.Trigger asChild><Button /></DropdownMenu.Trigger>`. Instead,
  style the Trigger directly or pass children as content.
- **No `onSelect` on Menu Items.** Use `onClick` on the item.
- **Confirm the API with `components/ui/<name>.tsx`** — it's owned code, so what's in the file is what exists.

When in doubt, read `src/components/ui/` for the actual component shape.

## TanStack Query + Kubb

- **Server state goes through TanStack Query** (`useQuery` / `useMutation`). No direct `fetch` in components.
- **The Kubb-generated client** lives at `packages/contracts/src/generated/`. Each endpoint has a `useXxx` hook and a
  plain `xxx()` fn.
- **Feature-local `api.ts`** wraps the Kubb hooks / fns with the shape the feature needs. See `features/auth/api.ts` for
  the pattern.
- **Mutations that establish a session** (login, verify, reset-verify) must call
  `queryClient.setQueryData(sessionQueryKey, user)` on success. See `features/auth/useSession.ts`.
- **Invalidate on realtime events.** On Socket.IO reconnect or `phase:resolved`, call
  `queryClient.invalidateQueries({ queryKey: gameQueryKey(id) })` to refetch authoritative state. (TanStack Query v5
  dropped the array shorthand — always pass a filters object.) Every per-game query key starts with `['games', id]` so
  that one call covers the game, its players and its chat.

## Orders

- **The command card only offers legal orders**, from `GET .../phases/current/legal-orders`; nothing is validated
  client-side. Targets are picked on the map (`orders/targeting.ts`, pure), with the province card hidden while picking.
- **Each order saves as it is given.** `useOrders` PUTs the whole set, with mutations serialized by `scope` so saves
  land in order. A 422 marks the refused rows from `problems[].index`; a 409 means the phase moved on, so the game
  refetches.
- **Readiness lives on the cached current phase** (`phase.readiness`), written with `patchReadiness`. Counts come only
  from `ready:changed` / `skip-grace:changed`: the server broadcasts before it answers, so a response's counts can be
  older than what's cached. Responses set the player's own `ready`, and a saved order sets `ready: false`, as the server
  does. Order saves and ready changes share one mutation scope (`phaseWritesScope`) so their answers arrive in order.
  The server doesn't say who voted to skip, so the player's own vote is remembered per grace period.

## Timeline

- **`useBoardView` (`features/game/timeline/`) decides which board is on screen**: the phase in progress, a past phase
  picked in the timeline, or an ended game's `finalBoard`. A past phase draws every power's orders with their results;
  `OrderArrows` fades a failed one and crosses it out. Order entry, Ready and the orders panel hide while a past phase
  is up.
- **History is under the game's key** (`['games', id, 'history']`), so the refetch on `phase:resolved` adds the new
  entry. A resolved phase never changes, so its query is `staleTime: 'static'`, which even that refetch skips. An ended
  game's board has the clock of a phase that never ran, so nothing names one for it.

## Realtime

- **One socket per game page.** `GameSocketProvider` (`features/game/socket/`) owns it: it connects only for seated
  players (the server refuses visitors), joins the game's room on every connect and refetches the game after each join,
  and handles the lifecycle events (`players:changed`, `game:started`, `game:cancelled`). Features listen through
  `useGameSocket()` and remove their listeners on cleanup. Never call `createGameSocket()` from a feature.
- **Resolution events go through `useLiveGame`** (`features/game/live-game.ts`). `phase:resolved` puts the next phase on
  the board from the event, ahead of the provider's refetch; `cd:changed` patches the seat and warns the player whose
  seat it is; `game:ended` opens the end dialog. A locked seat gives no orders and gets no Ready, since the server
  refuses its writes. The lock threshold is `AFK_LOCK_THRESHOLD` in `@diplomacy/game-types`, shared with the worker.
- **Tests never open a real socket.** `renderWithProviders(ui, { socket })` takes a `createFakeSocket()` from
  `src/test/fake-socket.ts`, which records joins and plays server events, reconnects and a reconnect that gives up.

## Auth flow

- **Routes under `/auth/*`** are all handled by `<AuthPanel mode="..." />` — one composer, five modes (login, register,
  register/verify, password-reset, password-reset/verify).
- **Protected routes wrap in `<AuthGate>`** (`features/auth/AuthGate.tsx`). It reads session via `useSession`, renders
  `null` while pending, redirects to `/auth/login?next=<path>` when no session.
- **`?next=` is path-only.** `features/auth/useNextPath.ts` validates — rejects `//evil.com` and absolute URLs. Always
  run `next` through this helper before `navigate()`.
- **Forms are split one-per-file** under `features/auth/`. `LoginForm`, `RegisterForm`, `RegisterVerifyForm`,
  `RegisterResendButton`, `PasswordResetForm`, `PasswordResetVerifyForm`. Don't recombine them.
- **Shared form parts** (`AuthField`, `PasswordInput`, `PasswordStrengthMeter`) live in
  `features/auth/AuthFormParts.tsx`.

## Forms

- **Use the inline event type** `(event: { preventDefault(): void })`, not `React.FormEvent`. React 19 deprecated the
  latter and will emit a warning.
- **Braces on guard clauses** (`return` / `throw`), even on one line. Non-guard single-line `if`s are fine. See
  `ProjectSourceCode/AGENTS.md` for the rule + examples.

## Map backdrop

- **`<MapBackdrop />` is rendered globally** in `App.tsx`, above `<Routes>`. Province hover + selection must work
  through overlays.
- **Overlays set `pointer-events-none`** on their outermost wrapper so clicks fall through to the map. See `AuthPanel`
  for the pattern.
- **Game routes draw their own board**, so the backdrop is off under `/game/*`. A page there that isn't the board (the
  waiting room, "Game not found") calls `useBlurredBackdrop()` to keep the map behind it.
- **Interactive elements inside the overlay** use `pointer-events-auto` locally.
- **Map interaction uses event delegation** — one `onClick` on the SVG root reads
  `event.target.closest('[data-province]')?.dataset.province` and dispatches to the Zustand store.

## Board pieces

- **The pieces are a three.js layer over the SVG map** (`features/map/three/`), lazy loaded so three.js stays out of the
  main bundle. Each frame copies the board's computed CSS tilt and zoom matrices, so the pieces follow the CSS board
  rather than owning a camera. Its `<Canvas>` keeps `pointerEvents: 'none'`; without it the canvas covers the map and
  hover, click, zoom and drag all stop.
- **Without WebGL** (`supportsWebGL()` in `webgl.ts`), `FlatPieces` draws godip's unit icons in the SVG instead.
- **Piece spots live in `features/map/piece-positions.json`**, over the defaults in `positions.ts`: each location's unit
  and dislodged spot in map coordinates, with an optional `angle` (degrees clockwise from facing west).
- **Piece models** are `public/models/*.stl`, CC BY-SA 4.0; credit in `public/models/ATTRIBUTIONS.md`. Colours, sizes
  and lights are in `three/style.ts`.
- **Players see province names, not codes.** Show `locationName()` / `provinceFacts()` from `features/game/names.ts`
  ("Liverpool", "Bulgaria (East Coast)"), with the code (`LVP`) at most as a small secondary label. Power names come
  from `POWER_NAMES` there too.
- **Supply centres take their owner's colour** once a board is passed to `MapCanvas` (`provinceTint` in `powers.ts`);
  other provinces keep their home colour.

## Routing

- **React Router v7.** Routes declared in `App.tsx`.
- **Each page is its own chunk.** Declare a new page with `lazyPage` in `src/pages.ts`, add it to the list in
  `preloadPages()` (run after the first paint), and route to it in `App.tsx`. Plain `lazy` suspends on every first
  render, which flashes the page loader when a page opens outside a navigation (e.g. after `AuthGate` loads the
  session). `MapBackdrop` stays outside the `<Suspense>`, so it never remounts.
- **Nested routes** are fine; prefer them over flat `/foo-bar` paths when the UI is nested.
- **Navigate programmatically with `useNavigate()` + `onClick`** — **don't** use `<Button asChild>` to wrap a `<Link>`.
  (shadcn-Base-UI constraint: no `asChild` on triggers. Buttons that navigate should take an
  `onClick={() => navigate(...)}` or be wrapped in `<Link>`.)
- **Link as the preferred wrapper for cards and other large clickable regions** — right-click to open in new tab,
  keyboard navigable, focus ring for free. See `features/lobby/GameCard.tsx`.

## MSW (dev + tests)

- **MSW handlers at `mocks/handlers/`** mock the OpenAPI endpoints for frontend-only dev + E2E.
- **Enable with `VITE_USE_MSW=true`** (local dev without a real backend).
- **Test fixtures use `ACCEPTED_CODE_PATTERN = /^\d{6}$/`** — any 6-digit code works. Don't hardcode specific codes; it
  makes the mocks brittle.
- **Login mocks gate on `verified`** — return 403 when the user is unverified, mirroring backend behavior.
- **Games mocks are stateful** (`mocks/handlers/games.ts`): seeded open games, create, join, and a private game behind
  the invite code `TREATY22` for trying code joins in dev.

## Styling

- **Tailwind v4.** Utility-first; avoid inline `style={{...}}` except for computed values (aspect ratios, dynamic
  sizing).
- **CSS variables for theme tokens** come from `index.css`. Don't hardcode colors — use `text-foreground`, `bg-card`,
  etc.
- **`<Themed>` wrapper** applies the app's color + font context. Feature-root components opt into it.
- **Large SVGs load as images** (`?url`), not `?react` components, which bundle them as JavaScript. Flags come from
  `FLAG_URL` in `assets/flags.ts`.

## Comments + naming

- **No single-char names.** Default to full words (`province`, `response`, `event`, `game`).
- **No `*Fab` naming.** Use `*Toggle` for floating corner buttons.
- **No "this file does X" comments.** Component name says it.
- **No em dashes** in code or comments. Colons, periods, or restructure.

## Testing

- **Vitest + Testing Library.** Component tests live next to the component (`*.test.tsx`).
- **Mock the Kubb client via MSW** — don't mock the hook itself. Tests exercise real `useQuery` / `useMutation` through
  the shared `QueryClientProvider`.
- **Real sessions in tests** come from MSW returning 200 with a user payload. Don't fake session state directly in the
  store.
- **Test harness in `src/test/`.** `setup.ts` starts an MSW worker with no handlers and loads `index.css` (so overlays
  and hit-testing behave as in the app); each test adds what it needs with `worker.use(...)`, and unhandled `/api/` and
  `/socket.io/` requests fail the test (Vite serves everything else). Each test unmounts when it ends, waits for the
  requests it already sent, and dismisses its toasts, so nothing carries into the next test. `msw.ts` has `signedIn()`,
  `makeGame()`, `makePlayer()` and `problemResponse()`; `render.tsx`'s
  `renderWithProviders(ui, { route, path, socket })` gives a fresh `QueryClient` (no retries), the game socket (a fake
  from `fake-socket.ts`) and a router whose `/game/:id` and other paths show marker pages, so a test can assert where a
  click led.
- **Tests run without the 3D pieces, the map's SVG filters or animations** (mocked in `src/test/setup.ts`): CI's runners
  draw them in software, several times slower. Check durations at CI speed with `VITE_SLOW_CPU=4 pnpm test`, which
  throttles the test page rather than loading the machine; no test should get near the 15 s limit.
- **New test-only dependencies go in `optimizeDeps.include`** (`vitest.config.ts`). One Vite only discovers mid-run
  reloads the page, which loads React twice and fails the running test.
- **Failed queries don't retry a 4xx** (`shouldRetryQuery` in `api/errors.ts`): retrying a 429 digs the limit deeper.
  Show failures with `problemMessage(error)`, which prefers the server's ProblemDetails `detail`.
- **E2E specs live in `e2e/`** (Playwright Test, `*.spec.ts`) and run against a real stack, never MSW. Sign in through
  the UI or API with the seeded `e2e-auth` user (`signIn` in `e2e/env.ts`); specs that need someone else's game use its
  second player, `hostCredentials()`, which prod doesn't have, so those specs can't be `@smoke`; build heavier world
  state with a backend scenario. Order specs play France in the `e2e-game` scenario's active game and put back any order
  they give, since every run shares that game. Tag a spec `@smoke` only if it is safe against prod: anything it creates,
  it deletes before it ends (create, assert, delete).

## What not to do

- Don't use `asChild` on shadcn triggers. It doesn't exist on Base UI.
- Don't use `onSelect` on shadcn menu items. Use `onClick`.
- Don't put endpoint wrappers in `src/api/client.ts` — that's infrastructure only (fetch + `ApiError`). Endpoints go in
  `features/<x>/api.ts`.
- Don't write session rows to a store directly — go through the mutation hooks that seed `sessionQueryKey`.
- Don't use `React.FormEvent` — it's deprecated. Use inline event types.
- Don't put components directly under `src/components/` unless they're truly cross-feature. Feature-specific UI goes in
  `features/<x>/`.
- Don't bypass `MapBackdrop`'s `pointer-events-none` convention. Breaking it means province hover stops working behind
  overlays.
