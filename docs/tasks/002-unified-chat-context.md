# 002 — Unified chat and Context Card

## Epic

### User Story

As a user of Second Memory, I want to capture personal reflections and ask questions in one chat screen. Right after I save a note, I want to see related past memories and optionally ask about them.

### Why it matters

Switching between **Self-Talk** and **Ask** creates friction. Combining them lets users immediately see how a new reflection connects to past notes. It turns capture from passive storage into an active companion.

### Use Cases

- **Case 1: Save with no relevant context**
  - *User action:* Types a reflection and clicks **Save**.
  - *App response:* Saves the note (`self_talk`) and appends it to the feed. No Context Card is shown when no past memories meet the relevance threshold.
- **Case 2: Ask (existing flow)**
  - *User action:* Types a question and clicks **Ask**.
  - *App response:* Runs normal retrieval via Ask Service and appends the assistant reply with citations.
- **Case 3: Save with related memories**
  - *User action:* Types a reflection and clicks **Save**.
  - *App response:* Saves the note and displays a transient **Context Card** with relevant past memories above the input bar.
- **Case 4: Save, see related memories, then ask about them**
  - *User action:* Clicks **Ask about these** on the Context Card. The input bar focuses with those memories attached. The user types a question and submits.
  - *App response:* Ask Service receives the new note ID, the related memory IDs, and the question. The first reply grounds its answer in those memories.

### Out of scope

- Persisting Ask chat transcripts in PostgreSQL.
- Changing daily Note or Ask credit limits and reset rules.
- Letting users create or edit tags from the Context Card.

### Acceptance Criteria

- [ ] Both `apps/web` and `apps/mobile` replace the separate **Self-Talk** / **Ask** mode switch with one unified screen.
- [ ] Users can trigger **Save** (creates a `self_talk` note) or **Ask** (sends a chat message) from the same input bar.
- [ ] Existing Ask session actions remain distinct from saving a note: **Summarize & Close** (saves a summary via `POST /v1/ask/end`) and **Discard** (closes via `POST /v1/ask/close`).
- [ ] Saving a note uses one `capture` (Note) credit. Fetching related memories uses no extra `ask`/LLM credit.
- [ ] After a successful **Save**, the UI shows a **Context Card** only when at least one past memory (excluding the newly saved note) meets the relevance threshold. Otherwise, the card stays hidden.
- [ ] The Context Card includes an **Ask about these** action and a way to dismiss the card.
- [ ] Clicking **Ask about these** focuses the input, attaches the newly saved note ID and shown memory IDs as pending context, and switches the submit intent to **Ask**. Users can cancel the attached context before sending.
- [ ] The in-session feed shows saved notes and current-session Ask messages in one chronological stream. Reloading continues to restore persisted memories from `GET /v1/memories`.
- [ ] Requesting context with `memoryIds` never exposes memories belonging to another tenant or user.

## Design document

### Architecture and diagrams

- **`packages/shared-types`:** Owns the extended request/response contracts (`includeContext`, `relatedMemories`, `memoryIds`, and internal batch-fetch types).
- **`packages/client-sdk`:** Sends the new optional fields from `MemoryApiClient` and `AskApiClient`.
- **`services/memory-service`:** Owns note persistence, `capture` credit charging, vector search for related memories, and the new internal batch-fetch endpoint.
- **`services/ask-service`:** Owns Ask sessions, `ask_message`/`ask_summary` credit charging, LLM prompt construction, and fetching user-selected memories from Memory Service.
- **`packages/ui`:** Composes `useNoteCapture` and `useAskChat` under a thin `useChat` coordinator hook.
- **`apps/web` and `apps/mobile`:** Render `ChatScreen` (feed, input bar, Context Card, and pending-context indicator). Both remove `ModeSwitch`.

```mermaid
sequenceDiagram
    participant App as Web or Mobile
    participant Mem as Memory Service
    participant Ask as Ask Service
    participant LLM as Embedding / Chat API

    App->>Mem: POST /v1/memories { entryType: 'self_talk', content, includeContext: true }
    Mem->>Mem: Charge capture credit (existing flow)
    opt inline embedding mode
        Mem->>LLM: Embed content
    end
    Mem->>Mem: Persist entry (+ embedding or outbox event)
    opt inline mode & not idempotency replay
        Mem->>Mem: Vector search excluding new entryId (minScore: CONTEXT_MIN_SCORE)
    end
    Mem-->>App: 201 { id, createdAt, relatedMemories }

    Note over App: User clicks "Ask about these", types question, submits
    App->>Ask: POST /v1/ask/messages { sessionId?, message, memoryIds }
    Ask->>Ask: Charge ask_message credit (existing flow)
    Ask->>Mem: POST /internal/v1/memories/by-ids { memoryIds }
    Mem-->>Ask: 200 { memories } (scoped to tenantId + userId)
    Ask->>LLM: Chat completion with separated context and question
    Ask-->>App: 200 { sessionId, answer, citations, confidence, lowConfidenceFlag }
```

### Database design

- **No schema changes or migrations required.**
- **Existing storage boundaries:**
  - PostgreSQL (`entries`, `entry_embeddings`) stores saved notes and conversation summaries. There is **no `chat` table** in `services/memory-service/prisma/schema.prisma`.
  - DynamoDB (or in-memory store locally) stores active Ask sessions with `SESSION_TTL_MS` (default 1 hour).
- **Unified feed scope:** Client state merges saved notes and current-session Ask turns chronologically. After a page refresh or app restart, only persisted PostgreSQL entries reload via `GET /v1/memories`.
- **Query updates in `MemoriesRepository`:**
  - Extend `searchByVector()` with optional `excludeEntryId` and `minScore` overrides. Exclude the new entry in SQL (`AND e.id <> $excludeId::uuid`) **before** `LIMIT` so the response still returns up to `topK` results.
  - Add `findByIds(context, ids)` querying `entries` with `tenantId`, `userId`, and `id IN (...)`. Uses the existing primary key plus ownership filtering.

### API specifications

#### Common rules

- Public routes use `Authorization: Bearer <Firebase ID token>`.
- Internal routes use IAM signing (in AWS) with `x-tenant-id` and `x-user-id`.
- Both services use `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. All fields use **camelCase**.

#### `POST /v1/memories` (modified)

- **Owner:** Memory Service.
- **Request:** Add optional `includeContext?: boolean` (default `false`) to `CreateMemoryDto` and `CreateMemoryRequest`.
- **Response (`201`):** Extend `CreateMemoryResponse` with `relatedMemories?: SearchMemoryResult[]`.
  - Reuse `SearchMemoryResult` (`id`, `entryType`, `content`, `occurredAt`, `score`), **not** `MemoryListItem` (which requires `createdAt` and optional `tags`).
  - Omit `relatedMemories` when `includeContext` is `false` or omitted.
  - Omit `relatedMemories` on idempotency replays to keep retries cheap and avoid reporting "no matches" when lookup was skipped.
  - Return `relatedMemories: []` when `includeContext` is `true` and:
    - no past entries pass `CONTEXT_MIN_SCORE`,
    - `EMBEDDING_STORAGE_MODE=worker` (no vector exists synchronously), or
    - the post-commit search fails.
- **Entry type:** Unified note saves continue sending `entryType: 'self_talk'`. The endpoint still accepts `'note' | 'self_talk'`.
- **Credits and failures:** `capture` credit charging stays unchanged before embedding and persistence. Post-commit search errors are logged as warnings and **never** fail the HTTP response or refund a committed save.
- **Config:** Add `CONTEXT_TOP_K` (default `5`) and `CONTEXT_MIN_SCORE` (default `0.35`, separate from `MIN_SEARCH_SCORE=0`) in `services/memory-service/src/config/configuration.ts` and `.env.example`.

#### `POST /internal/v1/memories/by-ids` (new)

- **Owner:** Memory Service (internal).
- **Caller:** Ask Service via `MemoryClientService`.
- **Request:** `{ memoryIds: string[] }` validated with `@IsArray()`, `@ArrayMinSize(1)`, `@ArrayMaxSize(10)`, and `@IsUUID('all', { each: true })`.
- **Response (`200`):**

```json
{
  "memories": [
    {
      "id": "uuid",
      "entryType": "self_talk",
      "content": "...",
      "occurredAt": "2026-12-19T06:00:00.000Z"
    }
  ]
}
```

- **Authorization & missing IDs:** Filter strictly by `tenantId` and `userId`. Silently omit IDs that do not exist or belong to another account.
- **Errors:** `400` for invalid payload, `403` for invalid internal context/IAM, `503` if PostgreSQL is unavailable.

#### `POST /v1/ask/messages` (modified)

- **Owner:** Ask Service. (Note: the existing route is `/v1/ask/messages`, not `/v1/ask`.)
- **Request:** Add optional `memoryIds?: string[]` to `AskMessageDto` and `AskMessageRequest`. Validate with `@IsOptional()`, `@IsArray()`, `@ArrayMaxSize(10)`, and `@IsUUID('all', { each: true })`. Deduplicate IDs before calling Memory Service.
- **Retrieval behavior:**
  - When `memoryIds` is omitted or empty, run existing `searchMemories()` behavior unchanged.
  - When `memoryIds` is non-empty, fetch those records via `POST /internal/v1/memories/by-ids` instead of running vector search.
  - If all supplied IDs are missing or filtered out by ownership, fall back to `searchMemories()`.
- **Confidence & citations:**
  - When injected memories are used, set `confidence: 1` and `lowConfidenceFlag: false` (since the user explicitly chose the context).
  - Return citations for the loaded memories so `POST /v1/ask/end` automatically includes them in `sourceReferences`.
- **Prompt framing & truncation:**
  - Clearly separate user-selected reference context from the user's new question in `buildSystemPrompt()`.
  - Preserve the input order (e.g., newly saved note first, then related memories) and label each item with its date and entry type.
  - Do **not** apply the 200-character `truncateExcerpt()` to injected memories. Use a dedicated cap (e.g., `2000` chars per memory, keeping citations truncated to 200 chars).
- **Multi-turn behavior:** Do **not** persist `memoryIds` in `SessionState`. This avoids changing session schema and respects DynamoDB's 384 KB payload cap. Turn 1 receives the injected memories; follow-up turns use conversation history plus normal `searchMemories()`.

### Technical decisions

- **Reuse the inline embedding vector:** In `inline` mode, `MemoriesService.create()` already embeds `request.content` before writing. Passing that same vector into `searchByVector()` avoids a second embedding call, cutting latency and API cost.
- **Graceful handling for `worker` mode:** In `worker` mode, embeddings are queued asynchronously via the outbox. Returning `relatedMemories: []` keeps saves fast and avoids extra synchronous embedding calls.
- **Dedicated `CONTEXT_MIN_SCORE` threshold:** `MIN_SEARCH_SCORE` currently defaults to `0`. Using a separate default (`0.35`, matching Ask Service's `CONFIDENCE_THRESHOLD`) makes Case 1 reachable instead of surfacing unrelated notes.
- **Hide empty Context Card:** Resolves the ambiguity between Case 1 and the original acceptance criteria. Hiding the card keeps capture quiet when nothing relevant exists.
- **Explicit UI controls instead of overloaded labels:**
  - Current `AskScreen` already labels `POST /v1/ask/end` as **Save**. Rename that session action to **Summarize & Close** (and `closeSession` to **Discard**) so **Save** unambiguously means "save a note".
  - Saving a note while an Ask session is active does **not** close or overwrite the Ask session. The note simply appends to the feed and can trigger a Context Card.
  - If the user clicks **Ask about these** while an Ask session is already active, attach the context to the next message in that session.
- **Hook composition over one monolithic hook:** Keep `useNoteCapture` and `useAskChat` focused in `packages/ui/src/api/`. Add a small `useChat` coordinator hook for the merged feed and transient Context Card state.
- **Alternatives considered:**
  - *Separate `POST /v1/memories/related` call vs combined `POST /v1/memories`:* A separate call keeps Save non-blocking and works better with async `worker` mode, but adds a round-trip and re-embeds the note in `inline` mode. Combined inline response is simpler for the primary `inline` deployment.
  - *Client-supplied raw text vs `memoryIds` on Ask:* Sending raw text avoids the new internal endpoint, but trusts client-provided content and bloats payloads. `memoryIds` keeps authorization and source-of-truth inside Memory Service.
  - *Monolithic `useChat` vs composed `useChat`:* Putting everything in one hook would mix credits, capture, session summaries, and Context Card state. Composing existing hooks follows repo modularity guidelines.

### Verification and rollout

- **Backward compatibility:** `includeContext` and `memoryIds` are optional. Existing clients keep working unchanged.
- **Rollout order:**
  1. Deploy `services/memory-service` (with `CONTEXT_MIN_SCORE` and `CONTEXT_TOP_K` configured).
  2. Deploy `services/ask-service`.
  3. Build shared packages and deploy `apps/web` and `apps/mobile`.
- **Rollback:** Revert client deployments first. Optional backend fields and the new internal endpoint remain harmless.
- **Key checks:**
  - Saving with `includeContext: true` consumes one `capture` credit and zero `ask` credits.
  - Newly created `entryId` never appears in `relatedMemories`, and up to `CONTEXT_TOP_K` past entries are returned.
  - Post-commit search failure still returns `201` with `relatedMemories: []`.
  - `POST /internal/v1/memories/by-ids` ignores unknown IDs and other users' IDs.
  - Long injected reflections are not truncated to 200 chars in the Ask prompt.
  - Both web and mobile verify Cases 1–4, cancelling pending context, and active session actions (**Summarize & Close** / **Discard**).

## Tasks

### 002-1 Update shared types and client SDK

- [ ] Add `MemoryContextItem` (or `Omit<SearchMemoryResult, 'score'>`), `FetchMemoriesByIdsRequest`, and `FetchMemoriesByIdsResponse` to `packages/shared-types`.
- [ ] Add optional `includeContext?: boolean` to `CreateMemoryRequest` and `relatedMemories?: SearchMemoryResult[]` to `CreateMemoryResponse`.
- [ ] Add optional `memoryIds?: string[]` to `AskMessageRequest`.
- [ ] Verify `packages/client-sdk` (`MemoryApiClient` and `AskApiClient`) forwards the new optional fields and `pnpm build:packages` succeeds.

### 002-2 Update Memory Service

- [ ] Add `CONTEXT_TOP_K` (default `5`) and `CONTEXT_MIN_SCORE` (default `0.35`) to `services/memory-service/src/config/configuration.ts` and `.env.example`.
- [ ] Add optional `includeContext?: boolean` to `CreateMemoryDto`.
- [ ] Extend `MemoriesRepository.searchByVector()` with optional `excludeEntryId` and `minScore` parameters, filtering `e.id <> $excludeId::uuid` in SQL before `LIMIT`.
- [ ] Add `MemoriesRepository.findByIds(context, ids)` scoped to `tenantId` and `userId`.
- [ ] Add `POST /internal/v1/memories/by-ids` to `InternalMemoriesController` with DTO validation (`ArrayMinSize(1)`, `ArrayMaxSize(10)`, `IsUUID('all', { each: true })`).
- [ ] Update `MemoriesService.createMemory()` to reuse the inline embedding vector after commit, exclude the new `entryId`, omit `relatedMemories` when `includeContext` is false or on idempotency replay, return `[]` in `worker` mode, and swallow post-commit search errors with a warning log.
- [ ] Verify with unit tests and `pnpm --filter @second-memory/memory-service test:e2e` covering `includeContext: true/false`, self-exclusion, `topK` count, `CONTEXT_MIN_SCORE`, idempotency replay, post-commit search failure, and cross-tenant isolation on `by-ids`.

### 002-3 Update Ask Service

- [ ] Add `getMemoriesByIds(context, memoryIds)` to `MemoryClientService`.
- [ ] Add optional `memoryIds?: string[]` validation to `AskMessageDto` (`ArrayMaxSize(10)`, `IsUUID('all', { each: true })`).
- [ ] Update `AskService.reply()` to deduplicate and fetch `memoryIds` when provided, fall back to `searchMemories()` if none resolve, set `confidence: 1` / `lowConfidenceFlag: false` when injected memories are used, and populate `citations` from them.
- [ ] Update `buildSystemPrompt()` in `prompts.ts` to separate injected reference context from the user question and cap injected memory text at a dedicated budget (e.g., `2000` chars) instead of 200 chars.
- [ ] Verify with `ask-service` unit tests covering injected context on turn 1, fallback on missing/unauthorized IDs, long reflection preservation, citations feeding into `ask/end` summary `sourceReferences`, and normal `searchMemories()` on turn 2.

### 002-4 Add `useChat` coordinator and context state in `packages/ui`

- [ ] Create a focused `useChat` hook in `packages/ui/src/api/` that composes `useNoteCapture` and `useAskChat`.
- [ ] Track a chronological in-session feed combining saved notes and current-session Ask turns (without modifying `useNoteCapture` or `useAskChat` responsibilities unnecessarily).
- [ ] Track transient `contextCard` state (saved note ID + `relatedMemories`) and `pendingContextIds` state with helpers to **Ask about these**, dismiss the card, and cancel pending context.
- [ ] Verify state transitions with unit tests for Cases 1–4, credit errors, and saving a note during an active Ask session.

### 002-5 Update web and mobile clients

- [ ] Replace `ModeSwitch`, `SelfTalkScreen`, and `AskScreen` with `ChatScreen` in both `apps/web` and `apps/mobile`.
- [ ] Render distinct **Save** and **Ask** actions on the input bar, plus **Summarize & Close** and **Discard** when an Ask session is active.
- [ ] Render the transient **Context Card** only when `relatedMemories.length > 0`, with **Ask about these** and dismiss controls.
- [ ] Show a clear pending-context indicator with a cancel button when **Ask about these** focuses the input.
- [ ] Verify Cases 1–4, empty-context hiding, credit error handling, and keyboard/scroll behavior on both web and mobile.

### 002-6 Update documentation and run workspace checks

- [ ] Update affected `README.md` files (root, `services/memory-service`, `services/ask-service`, `apps/web`, `apps/mobile`) to reflect the unified screen, new env vars, and API contract changes.
- [ ] Run `pnpm check`, `pnpm build`, `pnpm format:check`, and `pnpm --filter @second-memory/memory-service test:e2e`.
