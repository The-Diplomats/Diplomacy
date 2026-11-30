# @diplomacy/ai

LLM client for AI turns: strict structured output against any OpenAI-compatible host, the AI turn's prompt and answer
schema, plus a fixture-backed mock. No database or Redis.

```ts
import { createLlmClient, readLlmConfig } from '@diplomacy/ai';

const llm = createLlmClient(readLlmConfig()!); // readLlmConfig() is null without LLM_API_KEY
const { data, usage } = await llm.complete<Result>({ name, schema, messages, maxCompletionTokens });
```

Config: `LLM_API_KEY`, `LLM_BASE_URL` (default `https://api.groq.com/openai/v1`), `LLM_MODEL` (default
`openai/gpt-oss-120b`). The client never retries; a 429 throws `LlmRateLimitError` with `retryAfterMs`, and an unusable
answer (cut off, not JSON, or rejected by the host's own schema check) throws `LlmResponseError`.

AI turns (`turn.ts`): `buildTurnRequest(context)` turns a plain `TurnContext` (board, the power's legal orders, last
phase, notes, visible chat, the powers it can message) into a request whose `ai_turn` schema only allows those orders
and recipients, each written as `describeOrder` writes it; `retryTurnRequest` adds a rejected answer and the reasons.
The rules come first and never change, so the host can cache them. Chat goes inside `<untrusted_chat>` with `<` and `>`
escaped, so a message can't close the block. `voiceFor(gameId, seat)` gives each AI in a game its own chat voice from
`AI_VOICES`, and `plainChat` takes machine-looking typography (dashes and semicolons between clauses, curly quotes) out
of a message.

Mock: `createMockLlmServer(baseUrl)` from `@diplomacy/ai/mock` answers with `fixtures/llm/<schema name>.json`.

Tests: `pnpm --filter @diplomacy/ai run test` (Vitest).
