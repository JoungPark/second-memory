# Ask Service

NestJS RAG/chat orchestration service for Second Memory.

## Responsibilities

- Resolve Firebase ID tokens through User Service
- Maintain ask sessions with a sliding TTL
- Retrieve memories from Memory Service for grounding or fetch user-selected memories by ID
- Call an OpenAI-compatible LLM to compose answers with citations
- Charge one Ask credit before answering a message or saving a summary

## Prerequisites

- User Service running on loopback port `3003`
- Memory Service running on port `3001`
- OpenAI-compatible LLM endpoint (OpenAI, Groq, Ollama, etc.)

## Environment

Copy `.env.example` to `.env` and adjust values as needed.

Set `INTERNAL_USER_SERVICE_URL` to the trusted User Service endpoint. Standalone Ask defaults to `http://127.0.0.1:3003`. Lambda receives its URL from CDK and signs requests with its AWS execution role.

## Run locally

```bash
# from repo root
pnpm install
pnpm --filter @second-memory/ask-service dev
```

Default port: `3002`

## Swagger UI

Interactive API docs are available at [http://localhost:3002/docs](http://localhost:3002/docs).

Use the **Authorize** button to set a Firebase Bearer token for `/v1/*` routes.

## API

Sending a message or saving a new summary uses one Ask credit. This covers retrieval and embedding work in Memory Service. At zero Ask credits, either route returns HTTP 429 with `INSUFFICIENT_CREDITS`, both balances, and the reset time. The client uses the existing request bodies.

### `POST /v1/ask/messages`

Request:

```json
{
  "sessionId": "optional-existing-session-id",
  "message": "What did I write about travel?",
  "topK": 5,
  "filters": {
    "entryType": "note"
  },
  "memoryIds": ["optional-uuid", "optional-uuid"]
}
```

Response:

```json
{
  "sessionId": "generated-or-existing-session-id",
  "answer": "Grounded answer with [id=memory-id] citations",
  "citations": [
    {
      "memoryId": "memory-id",
      "entryType": "note",
      "excerpt": "Short excerpt..."
    }
  ],
  "confidence": 0.8,
  "lowConfidenceFlag": false
}
```

- `memoryIds` is optional (up to 10 UUIDs). IDs are deduplicated before calling Memory Service's `POST /internal/v1/memories/by-ids`.
- With no `memoryIds`, retrieval uses the normal vector search via `POST /internal/v1/memories/search`.
- With non-empty `memoryIds`, Ask uses those memories instead of vector search. If none resolve (missing or owned by another account), Ask falls back to normal search.
- Injected memories set `confidence: 1` and `lowConfidenceFlag: false`, and populate `citations` so `POST /v1/ask/end` includes them in `sourceReferences`.
- The system prompt separates user-selected reference context from the new question, preserves input order, and labels each item with its date and entry type. Retrieved and injected memory text is capped at 2000 characters per memory in the prompt; citation excerpts shown to the user remain capped at 200 characters.
- `memoryIds` applies only to the request that sends it and is not stored in session state. Follow-up turns without `memoryIds` use conversation history plus normal retrieval, searching with the last four user questions (up to 1,500 characters) plus the new message.

### `POST /v1/ask/end`

Save the conversation summary for the supplied `sessionId` (**Summarize & Close** in the clients). A retry can return a saved summary even after the session closes. Replaying a saved summary uses no credit.

### `POST /v1/ask/close`

Discard the active session (**Discard** in the clients). Uses no credit.

### `GET /health`

Returns HTTP 200 with `{"status":"ok","service":"ask-service"}` when the process is serving requests.

## LLM providers

The service uses a thin OpenAI-compatible client. Examples:

```bash
# OpenAI cloud
ASK_OPENAI_BASE_URL=https://api.openai.com/v1
ASK_OPENAI_API_KEY=sk-...
ASK_OPENAI_MODEL=gpt-6-luna

# Groq
ASK_OPENAI_BASE_URL=https://api.groq.com/openai/v1
ASK_OPENAI_API_KEY=gsk_...
ASK_OPENAI_MODEL=llama-3.3-70b-versatile

# Local Ollama
ASK_OPENAI_BASE_URL=http://localhost:11434/v1
ASK_OPENAI_API_KEY=ollama
ASK_OPENAI_MODEL=llama3.2
```

## Smoke test

```bash
curl -X POST http://localhost:3002/v1/ask/messages \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"What did I write about travel?"}'
```

## Notes

- Standalone sessions live in process memory. Lambda sessions use the DynamoDB table named by `ASK_SESSION_TABLE_NAME`. Activity refreshes the one-hour default expiry. DynamoDB removes expired items asynchronously.
- Lambda accepts up to 256 KiB of serialized turns and 384 KiB of total session payload, including a pending summary. If a write exceeds either limit, Ask returns HTTP 413 and keeps the prior conversation state.
- `POST /v1/ask/end` saves a conversation summary and removes the session. `POST /v1/ask/close` discards the session.
- Memory search uses vector similarity via memory-service (keyword fallback when embeddings are unavailable or not yet indexed).
- `memoryIds` is not persisted in session state, so session payloads stay within DynamoDB limits.

See the [AWS deployment instructions](../../infra/aws/README.md#ask-service) for the Lambda profile.

## DynamoDB session tests

Start DynamoDB Local and set `ASK_TEST_DYNAMODB_ENDPOINT` to its HTTP endpoint, then run `pnpm --filter @second-memory/ask-service test --runInBand` from the repository root. The tests create and remove a temporary table using local credentials.
