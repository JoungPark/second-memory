# 003 — Semantic memory search

## Epic

### User Story

As a user of Second Memory, I want to search my memories by meaning so I can find past reflections and notes even when I do not remember the exact wording.

### Why it matters

Semantic search lets users ask for memories by topic or concept and see the most relevant past entries across all of their history. Charging a Note credit keeps the embedding cost accounted for.

### Use Cases

- **Case 1: Search with results**
  - _User action:_ Opens the **Search** tab, types a topic or question, and submits.
  - _App response:_ Charges one Note credit and shows the most semantically relevant memories, newest relevance first.
- **Case 2: Search with no results**
  - _User action:_ Submits a non-empty search that matches nothing.
  - _App response:_ Keeps the query in the input and shows a dedicated no-results state naming the submitted query (for example, “No memories matched ‘feeling stuck’.”) with a hint to try different words or clear the search. The Note credit remains charged because the embedding call ran.
- **Case 3: Search tab with an empty query**
  - _User action:_ Opens the Search tab or clears the search input.
  - _App response:_ Shows neutral search guidance (for example, “Search your memories by meaning.”). No search request or credit charge is made. Pressing Enter/Search with an empty or whitespace-only query does nothing.
- **Case 4: Insufficient Note credits**
  - _User action:_ Submits a search with zero Note credits remaining.
  - _App response:_ Shows the Note credit error with the reset time and refreshes the credit balance. No embedding call is made.
- **Case 5: Ask still works**
  - _User action:_ Uses the Ask tab.
  - _App response:_ Ask Service continues using internal search as before, charged through the Ask message credit.

### Out of scope

- Filters (entry type, date range) in the search API or UI.
- Result actions such as **Ask about this** in the Search tab.
- Pagination for semantic search results.
- New daily credit limits or credit reset rules.
- Search across other users' or tenants' memories.

### Acceptance Criteria

- [ ] Both `apps/web` and `apps/mobile` add a **Search** tab alongside **Self-Talk** and **Ask**.
- [ ] The Search tab shows neutral search guidance when the query is empty and semantic results after a query is submitted.
- [ ] A zero-result search keeps the submitted query in the input and shows a distinct no-results state naming that query.
- [ ] Search submits explicitly (Enter or Search button), not on every keystroke, and requests `topK: 20`. Blank submissions do nothing.
- [ ] Results include all entry types and display content, date, entry type, and match score without result actions.
- [ ] Vector search results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded for both public and internal search. Keyword fallback results are not filtered by the vector threshold.
- [ ] Each search consumes one Note credit before calling the embedding API. Blank UI submissions, invalid API requests, and insufficient credits do not consume a credit or call the embedding API.
- [ ] Embedding-unavailable fallback to keyword search refunds the Note credit.
- [ ] Ask Service search shares the Memory Service vector threshold and is not charged a separate Note credit.
- [ ] Search never returns memories belonging to another tenant or user.

## Design document

### Architecture and diagrams

- **`packages/shared-types`:** Reuses `SearchMemoriesRequest`, `SearchMemoriesResponse`, and `SearchMemoryResult`. No contract changes are required for Option B credit charging.
- **`packages/client-sdk`:** Adds `MemoryApiClient.searchMemories(request)` calling the new public route.
- **`services/memory-service`:** Adds the public authenticated search route, request validation, Note credit charge/refund handling, and reuses existing embedding and repository search logic. Existing internal search stays uncharged for Ask Service.
- **`services/user-service`:** No code change. Search charges use the existing `capture` credit kind, which debits `noteRemaining`.
- **`packages/ui`:** Adds `useMemorySearch` for explicit search, results, loading/error state, and credit error refresh. Existing note-capture hooks are unchanged.
- **`apps/web` and `apps/mobile`:** Extend `AppMode` and `ModeSwitch` with `search` and add `SearchScreen` with a search input plus idle, loading, error, no-results, and result views. Existing Self-Talk behavior is unchanged.

```mermaid
sequenceDiagram
    participant App as Web or Mobile
    participant User as User Service
    participant Mem as Memory Service
    participant LLM as Embedding API
    participant DB as PostgreSQL

    App->>Mem: POST /v1/memories/search { query, topK: 20 }
    Mem->>User: Charge credit (kind: capture)
    alt insufficient credits
        User-->>Mem: insufficient_credits
        Mem-->>App: 429 { code: INSUFFICIENT_CREDITS, creditType: note, ... }
    else charged
        Mem->>LLM: Embed query
        alt embedding unavailable
            Mem->>User: Refund credit
            Mem->>DB: Keyword search (tenantId, userId)
            Mem-->>App: 200 { results } (keyword fallback)
        else embedding succeeded
            Mem->>DB: Vector search (tenantId, userId, topK: 20)
            opt no vector results
                Mem->>DB: Keyword search (tenantId, userId)
            end
            Mem-->>App: 200 { results }
        end
    end
```

### Database design

- **No schema changes or migrations required.**
- Searches reuse `entries` and `entry_embeddings` with existing `tenantId` + `userId` filtering.
- All entry types (`note`, `self_talk`, `conversation_summary`) are eligible.
- Existing `searchByVector` and keyword search filters remain available to the API but the UI does not send filters.

### API specifications

#### `POST /v1/memories/search` (new)

- **Owner:** Memory Service.
- **Auth:** Public route with `Authorization: Bearer <Firebase ID token>` (`UserServiceAuthGuard`).
- **Request:**

```json
{
  "query": "feeling overwhelmed at work",
  "topK": 20
}
```

- **Validation:**
  - `query`: required string, trimmed, 1–2000 characters.
  - `topK`: optional integer, default `20` for this route, clamped or validated to `1–50`.
  - Reject unknown fields via `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- **Response (`200`):** Reuses `SearchMemoriesResponse`:

```json
{
  "results": [
    {
      "id": "uuid",
      "entryType": "self_talk",
      "content": "...",
      "occurredAt": "2026-12-19T06:00:00.000Z",
      "score": 0.82
    }
  ]
}
```

- **Credits and failures:**
  - Empty/invalid query returns `400` before charging (clients do not send blank submissions).
  - Charge one Note credit (`capture` kind) before calling the embedding API. Insufficient credits returns `429` with the existing `InsufficientCreditsResponse` payload and no embedding call.
  - A successful search response keeps the charge, including zero results and keyword fallback after a successful embedding call returned no vector results.
  - If embedding is unavailable, refund the charge and fall back to keyword search.
  - Unexpected failures after charging and before returning results refund the charge.
  - Missing/unavailable credits client returns `503`.
- **Threshold:** Vector results with cosine similarity below `MIN_SEARCH_SCORE` (default `0.35`) are excluded in SQL before `LIMIT`. Public and internal search share this threshold; keyword fallback results are not filtered by the vector threshold.
- **Scoping:** Every query filters by `tenantId` and `userId`.

#### Existing internal search (shared vector threshold)

`POST /internal/v1/memories/search` keeps its current charging behavior and does not charge credits. Ask Service charges through `ask_message`. Internal search shares the `MIN_SEARCH_SCORE` vector threshold and keyword fallback behavior with public search.

### Client state model (`packages/ui`)

- **`useMemorySearch`:**
  - State: `query`, `setQuery`, `results`, `loading`, `error`, `searchedQuery` (or equivalent), `search()`, `clear()`.
  - Explicit `search()` only; no debounce or search-on-type. Blank/whitespace submissions are ignored.
  - Sends `topK: 20`.
  - Uses `useCreditAction` to surface insufficient-credit errors and refresh balances.
  - Clearing the query (via `clear()` or deleting the input to empty) hides prior results and returns the screen to the neutral search guidance state.
  - A completed search keeps `searchedQuery` until the next search or clear. The screen uses it to distinguish “no search submitted yet” (guidance) from “search completed with zero results” (no-results state naming `searchedQuery`).
- **Search results UI:** Shows guidance, loading, error, no-results, and result states. Each result shows content, date, entry type, and the raw match score to two decimal places (for example, `Score 0.82`). No actions.
- **No-results state:** Names the submitted query and tells the user to try different words or clear the search. It must remain visually distinct from the guidance state shown when the input is empty.

### Technical decisions

- **Charge Note credit with existing `capture` kind (Option B):** Reuses `noteRemaining` and the existing credits client without changing `CREDIT_ACTION_KINDS` or User Service. Trade-off: credit audit records searches as `capture`.
- **Public route wraps existing search logic:** Keeps the internal route uncharged so Ask Service does not double-charge. The public service method owns charge/refund; the internal method stays pure retrieval.
- **Explicit submit over live search:** Each request costs one Note credit and an embedding call, so typing must not trigger searches.
- **Single-purpose Search tab:** Search keeps one responsibility. The idle/guidance state and the no-results state are explicit and separate, and zero-result searches keep the submitted query visible with a clear next step.
- **Fixed `topK: 20`, no pagination:** Vector search returns a bounded ranked list; 20 balances usefulness and response size within the service max of 50.
- **Reuse `MIN_SEARCH_SCORE` with default `0.35`:** Vector search filters low-similarity matches for public search, internal search, and post-save related memories, matching Ask Service's confidence threshold. Keyword fallback uses a different score scale (query length ÷ content length), so it keeps its independent scoring and is not filtered by `MIN_SEARCH_SCORE`.
- **Keyword fallback preserved:** Maintains current availability behavior when embeddings are unavailable, with a refund because no embedding call succeeded.

### Verification and rollout

- **Rollback:** Remove the Search tab from client deployments first; the public endpoint can remain harmlessly.
- **Rollout order:**
  1. Deploy `services/memory-service`.
  2. Build shared packages and deploy `apps/web` and `apps/mobile`.
- **Key checks:**
  - Search charges one Note credit and returns ranked results across all entry types.
  - Vector results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded for public and internal search, while keyword fallback results keep independent scoring.
  - Blank UI submissions, invalid request bodies, and insufficient credits make no embedding call and do not charge.
  - Embedding-unavailable keyword fallback refunds the credit.
  - Tenant/user isolation holds for public search.
  - Ask flow still works without Note credit charges.
  - Web and mobile show neutral guidance for an empty Search query, semantic results on submit, a distinct query-named no-results state, and credit errors correctly.

## Tasks

### 003-1 Add public semantic search endpoint to Memory Service

- [x] Add request DTO for `POST /v1/memories/search` with `query` (1–2000 chars) and optional `topK` (integer 1–50), no filters, rejecting unknown fields.
- [x] Add authenticated `POST /v1/memories/search` controller route using `UserServiceAuthGuard`, defaulting `topK` to `20`.
- [x] Add a public search service method that charges one Note credit (`capture` kind) before embedding, refunds on embedding-unavailable keyword fallback or unexpected failure before returning results, keeps the charge on success/zero results, and handles missing credits client with `503`.
- [x] Keep `POST /internal/v1/memories/search` behavior and charging unchanged.
- [x] Verify with unit and e2e tests: auth, validation, charge/refund paths, 429 insufficient credits, embedding failure fallback, zero results, `topK`, all entry types, and cross-tenant/user isolation.

### 003-2 Add SDK search method

- [x] Add `MemoryApiClient.searchMemories(request: SearchMemoriesRequest): Promise<SearchMemoriesResponse>` posting to `/v1/memories/search`.
- [x] Verify with client-sdk tests or existing client test patterns and `pnpm build:packages`.

### 003-3 Add search hook in `packages/ui`

- [x] Add `useMemorySearch` in `packages/ui/src/api/` with explicit `search()`, `query`/`setQuery`, `results`, `loading`, `error`, `searchedQuery`, `clear()`, blank-submit guard, Note credit error handling/refresh, and `topK: 20`.
- [x] Keep existing `useNoteCapture` and Self-Talk behavior unchanged.
- [x] Export `useMemorySearch` and its types from `packages/ui/src/index.ts` and run `pnpm build:packages`.
- [x] Verify with unit tests: explicit search call shape (`topK: 20`), blank-submit no-op, loading/results/error states, insufficient Note credit handling, zero-result `searchedQuery`, clear() returning to the guidance state, and existing UI tests still passing.

### 003-4 Add Search tab to web and mobile

- [x] Extend `AppMode` with `'search'` and update `ModeSwitch` in both apps to render **Self-talk**, **Ask**, and **Search** tabs.
- [x] Add `SearchScreen` in both `apps/web` and `apps/mobile` with a search input, explicit submit (Enter/button) disabled for blank input, neutral guidance when empty, loading/error states, and result cards showing content, date, entry type, and match score (no actions).
- [x] In `SearchScreen`, keep the submitted query in the input and show a distinct query-named no-results state when the search returns zero matches.
- [x] Render `SearchScreen` from both `AuthenticatedView` components. Leave the related-memories card and Ask handoff in `SelfTalkScreen` unchanged.
- [x] Verify search with results, distinct query-named zero-results state, empty/cleared query guidance and blank-submit no-op, insufficient Note credits with balance refresh, normal Ask flow, existing Self-Talk behavior, and keyboard/focus/scroll behavior on both web and mobile.

### 003-5 Filter low-scoring vector search results

- [x] Change `MIN_SEARCH_SCORE` default from `0` to `0.35` in `configuration.ts` and `.env.example`, and use `0.35` as the repository fallback.
- [x] Apply `MIN_SEARCH_SCORE` to vector search for both public and internal search, excluding results below the threshold before `LIMIT`.
- [x] Keep keyword fallback scoring independent from `MIN_SEARCH_SCORE` so embedding-unavailable fallback matches are not dropped.
- [x] Verify with unit and e2e tests: low-similarity vectors are filtered for public and internal search while keyword fallback results below the vector threshold remain available.

### 003-6 Merge `CONTEXT_MIN_SCORE` into `MIN_SEARCH_SCORE`

- [x] Remove `search.contextMinScore` from Memory Service configuration and stop passing a `minScore` override for post-save related memories so they share `MIN_SEARCH_SCORE`.
- [x] Remove `CONTEXT_MIN_SCORE` from `.env.example`, README files, and tests.
- [x] Verify with Memory Service unit and e2e tests that related memories still filter by the shared vector threshold.

### 003-7 Update documentation and run workspace checks

- [x] Update affected `README.md` files (root, `services/memory-service`, `apps/web`, `apps/mobile`) to describe the Search tab, public search route, `MIN_SEARCH_SCORE` filtering, keyword fallback, Note credit charging, refund behavior, and unchanged Self-Talk flow.
- [x] Run `pnpm check`, `pnpm build`, `pnpm format:check`, and `pnpm --filter @second-memory/memory-service test:e2e`.
