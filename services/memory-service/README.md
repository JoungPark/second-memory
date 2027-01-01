# Memory Service

NestJS service for storing, listing, and searching user memories.

## Run locally

Copy `.env.example` to `.env` and configure PostgreSQL. Start User Service on port `3003` for authenticated capture and listing. Set `INTERNAL_USER_SERVICE_URL` when using a different trusted endpoint.

```bash
# from repo root
pnpm install
pnpm build:packages
pnpm --filter @second-memory/memory-service db:migrate
pnpm --filter @second-memory/memory-service dev
```

Memory listens on port `3001` by default.

## Configuration

Set these in `.env` (see `.env.example`):

| Variable                 | Default  | Purpose                                                                              |
| ------------------------ | -------- | ------------------------------------------------------------------------------------ |
| `EMBEDDING_STORAGE_MODE` | `inline` | `inline` embeds synchronously; `worker` indexes asynchronously via BullMQ            |
| `MIN_SEARCH_SCORE`       | `0.35`   | Minimum cosine similarity for external search, internal search, and related memories |
| `CONTEXT_TOP_K`          | `5`      | Maximum related memories returned after a save with `includeContext: true`           |

## Deploy to AWS

See the [CDK deployment README](../../infra/aws/README.md) for configuration, packaging, and deployment on Lambda Web Functions.

## E2E tests

Set `MEMORY_E2E_DATABASE_URL` to a disposable PostgreSQL database with pgvector
available. The suite applies migrations and deletes its database contents.
Run `pnpm --filter @second-memory/memory-service test:e2e` from the repository root.

## Swagger UI

Swagger UI is available at `/docs` in the local and external Lambda Web profiles. Fetch `/docs-json` for the OpenAPI document. [Local Swagger UI](http://localhost:3001/docs)

- Use **Authorize** with a Firebase ID token to call `/v1/memories`.
- The external Lambda Web docs cover `/health`, `/v1/memories`, and `/v1/memories/search`. The standalone development profile also exposes the internal routes for trusted callers using `x-tenant-id` and `x-user-id` headers.
- The AWS internal routes are described in the [internal Memory verification guide](../../infra/aws/README.md#verify-internal-memory).

## API

### `POST /v1/memories`

Create a memory with Firebase auth. A new entry costs one Note credit. Capture charges before embedding or queueing. An existing entry returned by its idempotency key uses no credit. At zero Note credits, the route returns HTTP 429 with `INSUFFICIENT_CREDITS`, both balances, and the reset time.

Request body (camelCase):

```json
{
  "entryType": "self_talk",
  "content": "Reflection text",
  "includeContext": true
}
```

Response (`201`):

```json
{
  "id": "uuid",
  "createdAt": "2026-12-19T06:00:00.000Z",
  "relatedMemories": [
    {
      "id": "uuid",
      "entryType": "self_talk",
      "content": "Related past memory",
      "occurredAt": "2026-12-01T08:00:00.000Z",
      "score": 0.82
    }
  ]
}
```

- `includeContext` is optional and defaults to `false`. Fetching related memories uses no extra Ask or LLM credit.
- `relatedMemories` uses `SearchMemoryResult` items. It is omitted when `includeContext` is false or on an idempotency replay.
- When `includeContext` is true, the response returns `relatedMemories: []` if no past entry passes `MIN_SEARCH_SCORE`, if `EMBEDDING_STORAGE_MODE=worker`, or if the post-commit search fails. Post-commit search errors are logged as warnings and never fail the save.
- Inline mode reuses the saved entry's embedding vector for the search and excludes the newly saved entry ID before `LIMIT`, so up to `CONTEXT_TOP_K` past entries are returned.
- `entryType` accepts `note` or `self_talk`. Self-Talk saves send `self_talk`.

### `GET /v1/memories`

List memories with optional filters (requires Firebase auth). Listing uses no credit.

### `POST /v1/memories/search`

Search memories by meaning with Firebase auth. Charges one Note credit (`capture` kind) before calling the embedding API.

Request body (camelCase):

```json
{
  "query": "feeling overwhelmed at work",
  "topK": 20
}
```

- `query` is required, trimmed, and must be 1–2000 characters.
- `topK` is optional and must be an integer from 1 to 50; it defaults to `20`.
- Filters and unknown fields are rejected with `400`.

Response (`200`):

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

- Results include all entry types and are scoped to the caller's `tenantId` and `userId`.
- Vector results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded before `LIMIT`.
- Successful searches keep the Note credit charge, including zero results and keyword fallback after a successful embedding call returned no vector matches.
- When embedding is unavailable, the route refunds the Note credit and falls back to keyword matching. Keyword fallback scores are independent and are not filtered by `MIN_SEARCH_SCORE`.
- Unexpected failures after charging but before returning results refund the credit.
- Invalid or blank queries return `400` before charging. Insufficient Note credits return `429` with `INSUFFICIENT_CREDITS`, both balances, and the reset time without calling the embedding API. A missing credits client returns `503`.

### `POST /internal/v1/memories`

Create an internal memory (requires `x-tenant-id` and `x-user-id` headers). Ask handles the charge for summaries. Internal create accepts `conversation_summary`, `email`, and `calendar_event`; external create remains limited to `note` and `self_talk`.

A `503` with `code: MEMORY_WRITE_REJECTED` confirms that the request did not save a memory. Ask uses this to refund the charge.

### `PUT /internal/v1/memories/{memoryId}`

Update an owned internal memory using `x-tenant-id` and `x-user-id` headers. Send `content` and optionally `occurredAt` and `sourceReferences`. Omitted optional fields are preserved. Entry type, tags, and idempotency key do not change.

The update re-embeds `content` and replaces the entry and embedding in one transaction. It returns `200` with `{ "id": "uuid" }` and does not charge credits. Unknown or foreign memory IDs return `404` before embedding. Invalid input returns `400`; embedding or database failure returns `503` without saving.

### `DELETE /internal/v1/memories/{memoryId}`

Delete an owned memory using the same account headers. Returns `204` on success. The entry's embeddings and tags are removed by database cascade. Unknown or foreign IDs return `404`; database failure returns `503`.

### `POST /internal/v1/memories/by-ids`

Fetch specific memories for trusted internal callers (Ask Service) using `x-tenant-id` and `x-user-id` headers. Results are filtered strictly by both `tenantId` and `userId`. Unknown IDs and IDs belonging to another tenant or user are silently omitted.

Request:

```json
{
  "memoryIds": ["uuid", "uuid"]
}
```

Validation requires 1–10 UUIDs. Response (`200`):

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

Returns `400` for an invalid payload, `403` for invalid internal context or IAM, and `503` if PostgreSQL is unavailable.

### `POST /internal/v1/memories/summary-by-session`

Read a saved summary by session ID. Requires the same account headers. Returns HTTP 200 with `summary` set to the saved result or `null`.

### `POST /internal/v1/memories/search`

Search memories by vector similarity (requires `x-tenant-id` and `x-user-id` headers). Ask includes this work in the message charge. Results below `MIN_SEARCH_SCORE` (default `0.35`) are excluded; keyword fallback scores are not filtered by this vector threshold.

### `POST /internal/v1/mcp/memories`

Create a `note` for an MCP client (requires `x-tenant-id` and `x-user-id` headers). Send `{ "content": "..." }` with an optional `idempotencyKey`. Content must contain a non-whitespace character and is limited to 10000 characters. The key is limited to 128 characters. The route uses the external save path, charges one Note credit, and does not look up related memories. Repeating a key returns the existing memory without another charge.

### `POST /internal/v1/mcp/memories/search`

Search memories for an MCP client using the external search path and credit rules. Send `{ "query": "..." }` with an optional `topK` from 1 to 50. The query is trimmed and limited to 2000 characters. `topK` defaults to 10. Zero-result searches keep the charge; unavailable embeddings refund it and use keyword fallback.

### `GET /health`

Returns service and database health.
