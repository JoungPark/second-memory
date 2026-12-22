# second-memory

Your second memory - capture today, remember forever.

## Monorepo (V1)

This repository is a pnpm + Turborepo monorepo aligned with the V1 architecture docs.

### Implemented

| Workspace                    | Status   | Description                                                                                                     |
| ---------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `apps/web`                   | Done     | Next.js web client — auth, Self-Talk capture with post-save Related Memories, Ask handoff, and ask chat         |
| `apps/mobile`                | Done     | Expo mobile client — same flows as web                                                                          |
| `services/memory-service`    | Done     | NestJS memory API — capture, list, vector search (keyword fallback), post-save related context, outbox → BullMQ |
| `services/worker-embeddings` | Optional | Python BullMQ worker — async embedding via local sentence-transformers (384 dims; not started by `pnpm dev`)    |
| `services/ask-service`       | Done     | NestJS RAG/chat orchestration, sessions, injected memory context, and conversation summaries                    |
| `services/user-service`      | Done     | Resolves Firebase identity and manages daily credit balances                                                    |
| `packages/*`                 | Partial  | Shared types, NestJS auth and credits clients, client SDK, UI hooks                                             |

## Repository Layout

```text
apps/
	web/                 # Next.js web client
	mobile/              # Expo mobile client

services/
	user-service/        # Firebase identity resolution
	memory-service/      # NestJS memory APIs, Prisma schema and migrations
	ask-service/         # NestJS RAG/chat orchestration
	worker-embeddings/   # Python BullMQ embedding worker

packages/
	shared-types/        # Shared contracts and DTOs
	nest-auth/           # Identity client, guards, request context
	nest-credits/        # Shared client for charging and refunding credits
	nest-internal-api/   # Signed HTTP transport for internal service calls
	shared-config/       # Shared lint/ts/build presets
	ui/                  # Shared UI hooks and components
	client-sdk/          # Typed client helpers

infra/
	aws/                 # CDK stacks for Memory, Ask, and User Service on Lambda Web Functions
	docker/
		docker-compose.yml # Redis + PostgreSQL (+ optional worker)
```

See the [AWS architecture](docs/architecture/aws-architecture.md) for service boundaries and the [deployment guide](infra/aws/README.md) for operational instructions.

## Tooling

- Workspace manager: pnpm workspaces
- Task runner: Turborepo
- Language baseline: TypeScript (apps/services except worker-embeddings, which is Python)

## Root Scripts

- `pnpm dev` runs `turbo run dev --parallel` (excludes `worker-embeddings`; start it separately when needed)
- `pnpm web:dev` runs the web app dev server only (`@second-memory/web`)
- `pnpm build` runs `turbo run build`
- `pnpm lint` runs `turbo run lint`
- `pnpm test` runs `turbo run test`
- `pnpm check` runs lint and unit tests across the workspace
- `pnpm format:check` verifies Prettier formatting

## Local Development

Start PostgreSQL and [set up DynamoDB Local for User Service](services/user-service/README.md). Then run the services you need.

```bash
# Run from the repository root. Start each dev service in its own terminal.
docker compose -f infra/docker/docker-compose.yml up -d postgres

# Copy the User, Memory and Ask Service .env.example files to .env and configure them.
pnpm install
pnpm build:packages
pnpm --filter @second-memory/memory-service db:migrate
pnpm --filter @second-memory/user-service dev
pnpm --filter @second-memory/memory-service dev
pnpm --filter @second-memory/ask-service dev

pnpm web:dev # or pnpm --filter @second-memory/web dev; serves https://localhost:3000
pnpm --filter @second-memory/mobile dev
```

The web dev server uses HTTPS (`next dev --experimental-https`) so local requests to deployed AWS Lambda endpoints pass CORS. Allow `https://localhost:3000` in `CORS_ORIGINS` when calling deployed services from the local web app.

Or run everything in parallel from the repo root (TypeScript apps only):

```bash
pnpm dev
```

The web and mobile headers show Note and Ask credits from User Service. Configure the app URLs in their environment files for a shared or deployed backend. [Web setup](apps/web/README.md) · [Mobile setup](apps/mobile/README.md)

### Optional: embedding worker (async BullMQ mode)

Only needed when `EMBEDDING_STORAGE_MODE=worker`. Not included in `pnpm dev`.

```bash
cd infra/docker && docker compose up -d postgres redis
pnpm --filter @second-memory/worker-embeddings dev
```

## Memory Service Database Setup

Memory Service owns the PostgreSQL schema and migrations under `services/memory-service/prisma`. Set `DATABASE_URL` in the Memory Service environment. User Service stores identities and credit balances in DynamoDB.

```bash
docker compose -f infra/docker/docker-compose.yml up -d postgres
pnpm --filter @second-memory/memory-service db:migrate
```

E2E tests require Postgres running and apply migrations automatically via `test/global-setup.ts`.

## Embedding Worker Setup (optional)

The embedding worker is a Python service for **async** BullMQ indexing (`EMBEDDING_STORAGE_MODE=worker`). It is **not** started by `pnpm dev`.

For local development, the recommended path is **inline mode** with OpenAI (`text-embedding-3-small`, 1536 dims) — see [Vector Search](#vector-search) below.

```bash
cd infra/docker && docker compose up -d postgres redis
pnpm --filter @second-memory/worker-embeddings dev
```

Or start it via Docker Compose:

```bash
cd infra/docker && docker compose up -d worker-embeddings
```

Note: the worker currently uses local `sentence-transformers/all-MiniLM-L6-v2` (384 dims), which does not match the 1536-dim pgvector schema. Use inline + OpenAI until the worker is updated.

## Vector Search

Internal memory search (`POST /internal/v1/memories/search`) embeds the query and ranks entries by cosine similarity using pgvector. By default, memory-service uses **inline mode** with OpenAI (`text-embedding-3-small`, 1536 dims). Set `EMBEDDING_BASE_URL`, `EMBEDDING_API_KEY`, and `EMBEDDING_MODEL` in memory-service `.env`. If the embedding service is down or entries are not yet embedded, search falls back to keyword matching.

Post-save related memories reuse the inline embedding vector and exclude the newly saved entry. Tune them with `CONTEXT_TOP_K` (default `5`) and `CONTEXT_MIN_SCORE` (default `0.35`, separate from `MIN_SEARCH_SCORE=0.35`). In `worker` mode no vector exists synchronously, so saves return `relatedMemories: []`.

Vector memory search applies `MIN_SEARCH_SCORE` (default `0.35`) to both public and internal search to exclude low-similarity matches. Keyword fallback matching keeps its own scoring and is not filtered by this vector threshold.

### Embedding storage modes

Set `EMBEDDING_STORAGE_MODE` on memory-service to control how entry vectors are indexed:

| Mode             | Value    | Behavior                                                                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Inline (default) | `inline` | memory-service embeds via HTTP and writes to `entry_embeddings` synchronously on create. No Redis or queue consumer required. |
| Worker           | `worker` | Async via outbox → BullMQ → `worker-embeddings`. Requires Redis and the Python worker.                                        |

Use `inline` for local dev and deployments without Redis. Use `worker` only when you need async indexing and have updated the Python worker to produce 1536-dim vectors.
