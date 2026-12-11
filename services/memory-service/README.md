# Memory Service

NestJS service for storing, listing, and searching user memories.

## Run locally

Copy `.env.example` to `.env` and configure PostgreSQL. Start User Service on port `3003` for authenticated capture and listing. Set `USER_SERVICE_URL` when using a different trusted endpoint.

```bash
# from repo root
pnpm install
pnpm build:packages
pnpm --filter @second-memory/memory-service db:migrate
pnpm --filter @second-memory/memory-service dev
```

Memory listens on port `3001` by default.

## Deploy to AWS

See the [CDK deployment README](../../infra/aws/README.md) for configuration, packaging, and deployment on Lambda Web Functions.

## E2E tests

Set `MEMORY_E2E_DATABASE_URL` to a disposable PostgreSQL database with pgvector
available. The suite applies migrations and deletes its database contents.
Run `pnpm --filter @second-memory/memory-service test:e2e` from the repository root.

## Swagger UI

Swagger UI is available at `/docs` in the local and public Lambda Web profiles. Fetch `/docs-json` for the OpenAPI document. [Local Swagger UI](http://localhost:3001/docs)

- Use **Authorize** with a Firebase ID token to call `/v1/memories`.
- The public Lambda Web docs cover `/health` and `/v1/memories`. The standalone development profile also exposes the internal routes for trusted callers using `x-tenant-id` and `x-user-id` headers.
- The AWS internal routes are described in the [internal Memory verification guide](../../infra/aws/README.md#verify-internal-memory).

## API

### `POST /v1/memories`

Create a memory with Firebase auth. A new entry costs one Note credit. Capture charges before embedding or queueing. An existing entry returned by its idempotency key uses no credit. At zero Note credits, the route returns HTTP 429 with `INSUFFICIENT_CREDITS`, both balances, and the reset time.

### `GET /v1/memories`

List memories with optional filters (requires Firebase auth). Listing uses no credit.

### `POST /internal/v1/memories`

Create an internal memory (requires `x-tenant-id` and `x-user-id` headers). Ask handles the charge for summaries.

A `503` with `code: MEMORY_WRITE_REJECTED` confirms that the request did not save a memory. Ask uses this to refund the charge.

### `POST /internal/v1/memories/summary-by-session`

Read a saved summary by session ID. Requires the same account headers. Returns HTTP 200 with `summary` set to the saved result or `null`.

### `POST /internal/v1/memories/search`

Search memories by vector similarity (requires `x-tenant-id` and `x-user-id` headers). Ask includes this work in the message charge.

### `GET /health`

Returns service and database health.
