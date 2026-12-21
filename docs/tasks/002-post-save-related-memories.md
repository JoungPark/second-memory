# 002 — Post-save related memories and Ask handoff

## Epic

### User Story

As a user of Second Memory, I want to capture personal reflections in Self-Talk and immediately see related past memories. After saving a note, I want to be able to continue to Ask with those memories attached.

### Why it matters

Saving a reflection is the moment when past context is most relevant. Surfacing forgotten memories right after **Save** turns capture from passive storage into an active reminder. The user can stay in Self-Talk or hand the context over to Ask in one click.

Keeping Self-Talk and Ask as separate tabs preserves each flow's focus. It also avoids the complexity of a merged feed and client-side ordering.

### Use Cases

- **Case 1: Save with no relevant context**
  - *User action:* Types a reflection in Self-Talk and clicks **Save**.
  - *App response:* Saves the note (`self_talk`) and refreshes recent memories. No Related Memories card is shown when no past memories meet the relevance threshold.
- **Case 2: Ask (existing flow)**
  - *User action:* Switches to the Ask tab, types a question, and submits.
  - *App response:* Runs normal retrieval via Ask Service and appends the assistant reply with citations. No context is attached by a normal tab switch.
- **Case 3: Save with related memories**
  - *User action:* Types a reflection in Self-Talk and clicks **Save**.
  - *App response:* Saves the note and shows an inline **Related Memories** card in Self-Talk with relevant past memories.
- **Case 4: Save, see related memories, then ask about them**
  - *User action:* Clicks **Ask about these** on the Related Memories card.
  - *App response:* Switches to the Ask tab, focuses the Ask input, and shows the newly saved note ID and shown memory IDs as pending context. The user types a question and submits. Ask Service receives the memory IDs and grounds the first reply in those memories.

### Out of scope

- Merging Self-Talk and Ask into one screen.
- Persisting Ask chat transcripts in PostgreSQL.
- Persisting pending Ask context across page reloads or app restarts.
- Changing daily Note or Ask credit limits and reset rules.
- Letting users create or edit tags from the Related Memories card.

### Acceptance Criteria

- [ ] Both `apps/web` and `apps/mobile` keep separate **Self-Talk** and **Ask** tabs with `ModeSwitch`.
- [ ] Self-Talk has a **Save** action that creates a `self_talk` note. Ask keeps its own message submit action.
- [ ] Ask session actions remain distinct from saving a note: **Summarize & Close** (saves a summary via `POST /v1/ask/end`) and **Discard** (closes via `POST /v1/ask/close`).
- [ ] Saving a note uses one `capture` (Note) credit. Fetching related memories uses no extra `ask`/LLM credit.
- [ ] After a successful **Save** in Self-Talk, the UI shows a **Related Memories** card only when at least one past memory (excluding the newly saved note) meets the relevance threshold. Otherwise, the card stays hidden and any previous card is cleared.
- [ ] The Related Memories card includes an **Ask about these** action and a way to dismiss the card.
- [ ] Clicking **Ask about these** switches to the Ask tab, focuses the Ask input, and attaches the newly saved note ID and shown memory IDs as pending context.
- [ ] The Ask tab shows pending context with a cancel control before the next message is sent. Normal tab switches do not attach context.
- [ ] Self-Talk recent memories reload from `GET /v1/memories`. Ask transcripts remain in-session only.
- [ ] Requesting context with `memoryIds` never exposes memories belonging to another tenant or user.

## Design document

### Architecture and diagrams

- **`packages/shared-types`:** Owns the extended request/response contracts (`includeContext`, `relatedMemories`, `memoryIds`, and internal batch-fetch types).
- **`packages/client-sdk`:** Sends the new optional fields from `MemoryApiClient` and `AskApiClient`.
- **`services/memory-service`:** Owns note persistence, `capture` credit charging, vector search for related memories, and the new internal batch-fetch endpoint.
- **`services/ask-service`:** Owns Ask sessions, `ask_message`/`ask_summary` credit charging, LLM prompt construction, and fetching user-selected memories from Memory Service.
- **`packages/ui`:** Keeps `useNoteCapture` and `useAskChat` focused on their existing flows. Extends them for related context and pending `memoryIds`. Adds a small `PendingAskContextProvider` / `usePendingAskContext` for the Self-Talk → Ask handoff.
- **`apps/web` and `apps/mobile`:** Keep `ModeSwitch`, `SelfTalkScreen`, and `AskScreen`. Add the Related Memories card to Self-Talk, pending-context handling to Ask, and wrap `AuthenticatedView` with `PendingAskContextProvider`.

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
    Note over App: Self-Talk shows Related Memories card when relatedMemories is non-empty
    Note over App: User clicks "Ask about these", switches to Ask tab, types question, submits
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
- **Client state scope:** Self-Talk keeps using `useNoteCapture` and `useRecentMemories`, which reload persisted entries via `GET /v1/memories`. Ask turns stay in `useAskChat` in-memory state. Pending Ask context lives in a client provider only and is not persisted; reloading clears it.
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
- **Entry type:** Self-Talk note saves continue sending `entryType: 'self_talk'`. The endpoint still accepts `'note' | 'self_talk'`.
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
  - Preserve the input order (e.g., older related memories first, then the newly saved note) and label each item with its date and entry type.
  - Do **not** apply the 200-character `truncateExcerpt()` to injected memories. Use a dedicated cap (e.g., `2000` chars per memory, keeping citations truncated to 200 chars).
- **Multi-turn behavior:** Do **not** persist `memoryIds` in `SessionState`. This avoids changing session schema and respects DynamoDB's 384 KB payload cap. A message uses injected memories only when the client attaches context on that request; follow-up turns without `memoryIds` use conversation history plus normal `searchMemories()`.

### Client state model (`packages/ui`)

- **Hook contracts:**
  - `useNoteCapture` sends `includeContext: true` and returns the created note (`id`, `createdAt`, `content`, `entryType`) plus `relatedMemories`, keeping existing return fields backward compatible.
  - `useAskChat.sendMessage(text, options?: { memoryIds })` accepts optional `memoryIds` and forwards them to `AskApiClient.sendMessage` only when non-empty. It returns a result status (`'sent' | 'insufficient_credits' | 'error'`) so callers know when to clear pending context.
  - `PendingAskContextProvider` / `usePendingAskContext` in `packages/ui/src/api/` stores `pendingContextIds` with `setPendingContext` and `clearPendingContext`. The context survives the Self-Talk → Ask tab switch and is not persisted.
- **Related Memories card:** State is local to `SelfTalkScreen` and driven by the `createMemory` response. The card appears only when `relatedMemories.length > 0`; the newly saved note renders in a separate block directly above the Related Memories card. A card with no matches, a dismissed card, or a new Save with no matches clears it.
- **Ask about these handoff:** Sets pending context to the deduplicated memories `[...relatedMemories (oldest first), savedNote]`, switches the app mode to `ask`, and focuses the Ask input. Normal `ModeSwitch` changes do not set pending context.
- **Pending context lifecycle:**
  - Show the attached memories at the top of the chat in `AskScreen` with a cancel control while pending context is non-empty. Label the last attached item as the user's new message (`kind: 'new_message'`) so it is not mistaken for a past memory.
  - Send `memoryIds` with the next Ask message and clear pending context only after a successful send.
  - Keep pending context after insufficient-credit or request failures so a retry reuses it.
  - Clear pending context on explicit cancel.
- **Session behavior:** Ask turns remain in-session state. Switching tabs already unmounts `AskScreen` in the current apps; a follow-up from Self-Talk starts a fresh Ask session. If an Ask session is active in the mounted screen, context attaches to its next message.
- **Testing:** `packages/ui` needs Vitest, jsdom, and `@testing-library/react` configured with a real `test` script before hook tests can run.

### Technical decisions

- **Reuse the inline embedding vector:** In `inline` mode, `MemoriesService.create()` already embeds `request.content` before writing. Passing that same vector into `searchByVector()` avoids a second embedding call, cutting latency and API cost.
- **Graceful handling for `worker` mode:** In `worker` mode, embeddings are queued asynchronously via the outbox. Returning `relatedMemories: []` keeps saves fast and avoids extra synchronous embedding calls.
- **Dedicated `CONTEXT_MIN_SCORE` threshold:** `MIN_SEARCH_SCORE` currently defaults to `0`. Using a separate default (`0.35`, matching Ask Service's `CONFIDENCE_THRESHOLD`) makes Case 1 reachable instead of surfacing unrelated notes.
- **Hide empty Related Memories card:** Hiding the card keeps capture quiet when nothing relevant exists.
- **Trigger on Save, not on leaving Self-Talk:** The reminder is most useful right after Save, while the reflection is fresh. Leaving-page triggers are ambiguous (tab switch, Settings, sign-out) and can interrupt unrelated Ask flows.
- **Explicit UI controls instead of overloaded labels:**
  - Current `AskScreen` labels `POST /v1/ask/end` as **Save**. Rename that session action to **Summarize & Close** (and `closeSession` to **Discard**) so **Save** unambiguously means "save a note".
  - Self-Talk's primary action is labeled **Save**.
  - Normal tab switches carry no pending context.
- **Separate screens with a thin handoff provider:** Keep `ModeSwitch`, `SelfTalkScreen`, and `AskScreen`. Avoid a unified `ChatScreen` and `useChat` coordinator so capture and Ask keep separate responsibilities.
- **Alternatives considered:**
  - *Unified Self-Talk/Ask ChatScreen with merged feed:* Requires chronological merging, client timestamps, dedupe, and a larger coordinator hook without being needed for the core reminder + follow-up goal.
  - *Show reminder when leaving Self-Talk:* Delays feedback and fires on unrelated navigation. Post-save inline card is more direct and dismissible.
  - *Dedicated ask-2 screen vs existing Ask tab:* Reusing Ask tab with a pending-context indicator avoids duplicating the Ask UI.
  - *Separate `POST /v1/memories/related` call vs combined `POST /v1/memories`:* A separate call keeps Save non-blocking and works better with async `worker` mode, but adds a round-trip and re-embeds the note in `inline` mode. Combined inline response is simpler for the primary `inline` deployment.
  - *Client-supplied raw text vs `memoryIds` on Ask:* Sending raw text avoids the new internal endpoint, but trusts client-provided content and bloats payloads. `memoryIds` keeps authorization and source-of-truth inside Memory Service.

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
  - Both web and mobile verify Cases 1–4, cancelling pending context, normal tab switches without context, retry after failed Ask, and active session actions (**Summarize & Close** / **Discard**).

## Tasks

### 002-1 Update shared types and client SDK

- [x] Add `MemoryContextItem` (or `Omit<SearchMemoryResult, 'score'>`), `FetchMemoriesByIdsRequest`, and `FetchMemoriesByIdsResponse` to `packages/shared-types`.
- [x] Add optional `includeContext?: boolean` to `CreateMemoryRequest` and `relatedMemories?: SearchMemoryResult[]` to `CreateMemoryResponse`.
- [x] Add optional `memoryIds?: string[]` to `AskMessageRequest`.
- [x] Verify `packages/client-sdk` (`MemoryApiClient` and `AskApiClient`) forwards the new optional fields and `pnpm build:packages` succeeds.

### 002-2 Update Memory Service

- [x] Add `CONTEXT_TOP_K` (default `5`) and `CONTEXT_MIN_SCORE` (default `0.35`) to `services/memory-service/src/config/configuration.ts` and `.env.example`.
- [x] Add optional `includeContext?: boolean` to `CreateMemoryDto`.
- [x] Extend `MemoriesRepository.searchByVector()` with optional `excludeEntryId` and `minScore` parameters, filtering `e.id <> $excludeId::uuid` in SQL before `LIMIT`.
- [x] Add `MemoriesRepository.findByIds(context, ids)` scoped to `tenantId` and `userId`.
- [x] Add `POST /internal/v1/memories/by-ids` to `InternalMemoriesController` with DTO validation (`ArrayMinSize(1)`, `ArrayMaxSize(10)`, `IsUUID('all', { each: true })`).
- [x] Update `MemoriesService.createMemory()` to reuse the inline embedding vector after commit, exclude the new `entryId`, omit `relatedMemories` when `includeContext` is false or on idempotency replay, return `[]` in `worker` mode, and swallow post-commit search errors with a warning log.
- [ ] Verify with unit tests and `pnpm --filter @second-memory/memory-service test:e2e` covering `includeContext: true/false`, self-exclusion, `topK` count, `CONTEXT_MIN_SCORE`, idempotency replay, post-commit search failure, and cross-tenant isolation on `by-ids`.

### 002-3 Update Ask Service

- [x] Add `getMemoriesByIds(context, memoryIds)` to `MemoryClientService`.
- [x] Add optional `memoryIds?: string[]` validation to `AskMessageDto` (`ArrayMaxSize(10)`, `IsUUID('all', { each: true })`).
- [x] Update `AskService.reply()` to deduplicate and fetch `memoryIds` when provided, fall back to `searchMemories()` if none resolve, set `confidence: 1` / `lowConfidenceFlag: false` when injected memories are used, and populate `citations` from them.
- [x] Update `buildSystemPrompt()` in `prompts.ts` to separate injected reference context from the user question and cap injected memory text at a dedicated budget (e.g., `2000` chars) instead of 200 chars.
- [x] Verify with `ask-service` unit tests covering injected context on turn 1, fallback on missing/unauthorized IDs, long reflection preservation, citations feeding into `ask/end` summary `sourceReferences`, and normal `searchMemories()` on turn 2.

### 002-4 Add pending-context handoff and capture context state in `packages/ui`

- [x] Provision hook test infrastructure in `packages/ui`: add Vitest, jsdom, and `@testing-library/react` (check latest stable versions), configure `testEnvironment: 'jsdom'`, support TSX in the package tsconfig, and replace the placeholder `test` script with a real runner.
- [x] Extend `useNoteCapture` to send `includeContext: true` and return the created note (`id`, `createdAt`, `content`, `entryType`) plus `relatedMemories`. Keep existing return fields backward compatible.
- [x] Extend `useAskChat.sendMessage(text, options?: { memoryIds })` to forward non-empty `memoryIds` to `AskApiClient.sendMessage` and return `'sent' | 'insufficient_credits' | 'error'` (or `void` when ignored) so callers can clear pending context only after success.
- [x] Add `PendingAskContextProvider` and `usePendingAskContext` in `packages/ui/src/api/` exposing `pendingContextIds`, `setPendingContext`, and `clearPendingContext`. Do not persist pending context.
- [x] Export the new provider, types, and updated hook types from `packages/ui/src/index.ts` and run `pnpm build:packages`.
- [x] Verify with unit tests: `useNoteCapture` sends `includeContext` and returns related memories; `useAskChat` forwards/dedupes `memoryIds` and omits them when empty; pending context can be set and cancelled; context clears after a successful Ask and remains after request or insufficient-credit failure; Save and Ask credit errors are reported separately.

### 002-5 Update web and mobile clients

- [x] Keep `ModeSwitch`, `SelfTalkScreen`, and `AskScreen` in both `apps/web` and `apps/mobile`; wrap `AuthenticatedView` with `PendingAskContextProvider`.
- [x] In `SelfTalkScreen`, label the primary action **Save** and show an inline **Related Memories** card after a successful Save only when `relatedMemories.length > 0`. Hide it when empty or dismissed, and clear it on a new Save with no matches.
- [x] Wire **Ask about these** to set pending context to the deduplicated `[savedNoteId, ...shownMemoryIds]`, switch `mode` to `ask`, and focus the Ask input. Normal `ModeSwitch` changes must not attach context.
- [x] In `AskScreen`, rename **Save** to **Summarize & Close** and **Close** to **Discard**. Show a clear pending-context indicator with a cancel button, send `memoryIds` with the next Ask message, clear only after success, and retain on failure or insufficient credits.
- [x] Verify Cases 1–4, empty-context hiding, card dismissal, cancelling pending context, retry after failed Ask, credit error handling, and keyboard/focus/scroll behavior on both web and mobile.

### 002-6 Update documentation and run workspace checks

- [ ] Update affected `README.md` files (root, `services/memory-service`, `services/ask-service`, `apps/web`, `apps/mobile`) to reflect the separate Self-Talk and Ask tabs, post-save Related Memories card, pending-context handoff, new env vars, and API contract changes.
- [ ] Run `pnpm check`, `pnpm build`, `pnpm format:check`, and `pnpm --filter @second-memory/memory-service test:e2e`.
