# AWS Architecture

The six CDK stacks define nine Node.js 24 Lambda Web Functions for the NestJS backends. The Next.js web app runs on Vercel and the Expo mobile app ships independently. Both clients sign in through Firebase and call the external Memory, Ask, Integrations, User, and OAuth APIs. AI clients connect through the OAuth Service authorization and consent flow, then call the OAuth-protected MCP endpoint. [CDK app](../../infra/aws/bin/second-memory.ts) · [Deployment guide](../../infra/aws/github-actions-deployment.md)

```mermaid
flowchart LR
    Clients[Web and mobile clients] -->|Sign in| Firebase[Firebase Auth]
    Clients -->|Firebase ID token| ExternalMemory[External Memory]
    Clients -->|Firebase ID token| Ask[Ask]
    Clients -->|Firebase ID token| Integrations[Integrations]
    Clients -->|Firebase ID token| ExternalOAuth[External OAuth Service]
    AIClients[AI clients] -->|OAuth 2.1| ExternalOAuth
    AIClients -->|OAuth bearer token| ExternalMcp[External MCP]
    ExternalMcp -->|Introspect token| InternalOAuth[Internal OAuth Service]
    ExternalMcp -->|Search and create memories| InternalMemory[Internal Memory]
    ExternalMemory -->|Resolve identity| User[Internal User Service]
    Ask -->|Resolve identity| User
    Integrations -->|Resolve identity and credits| User
    ExternalOAuth -->|Resolve identity| User
    Ask -->|Search and save summaries| InternalMemory[Internal Memory]
    Integrations -->|Create, update, and delete memories| InternalMemory
    Integrations -->|Google OAuth, Gmail, and Calendar| Google[Google APIs]
    User --> UserData[(DynamoDB UserData)]
    ExternalUser[External User Service] --> UserData
    Ask --> Sessions[(DynamoDB sessions)]
    Integrations --> IntegrationData[(DynamoDB IntegrationData)]
    ExternalOAuth --> OAuthData[(DynamoDB OAuthData)]
    InternalOAuth --> OAuthData
    ExternalMemory --> Postgres[(PostgreSQL and pgvector)]
    InternalMemory --> Postgres
    ExternalMemory --> Embedding[Embedding provider]
    InternalMemory --> Embedding
    Ask --> Chat[Chat provider]
```

## Endpoints and authentication

| CDK stack                         | Endpoint              | Access                                                                       | Application routes                                                                                                                                                              |
| --------------------------------- | --------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SecondMemoryMemoryService`       | External Memory       | Firebase bearer token                                                        | `GET` and `POST /v1/memories`                                                                                                                                                   |
| `SecondMemoryMemoryService`       | Internal Memory       | AWS IAM                                                                      | `POST /internal/v1/memories`, search/lookup routes, MCP memory routes, `PUT /internal/v1/memories/{memoryId}`, and `DELETE /internal/v1/memories/{memoryId}`                    |
| `SecondMemoryAskService`          | External Ask          | Firebase bearer token                                                        | `POST /v1/ask/messages`, `POST /v1/ask/end`, and `POST /v1/ask/close`                                                                                                           |
| `SecondMemoryUserService`         | External User Service | Firebase bearer token                                                        | `GET /v1/credits`                                                                                                                                                               |
| `SecondMemoryUserService`         | Internal User Service | AWS IAM                                                                      | `POST /internal/v1/auth/resolve`, `POST /internal/v1/credits/charge`, and `POST /internal/v1/credits/refund`                                                                    |
| `SecondMemoryIntegrationsService` | External Integrations | Firebase bearer token; OAuth callback protected by state                     | Google connection and OAuth routes, manual Gmail sync, Calendar picker and selection, and manual Calendar sync. [Route list](../../services/integrations-service/README.md#api) |
| `SecondMemoryOAuthService`        | External OAuth        | OAuth protocol clients; Firebase bearer token for consent and connected apps | Discovery, authorization, token, registration, revocation, consent, and connected-app routes. [Route list](../../services/oauth-service/README.md#oauth-protocol)               |
| `SecondMemoryOAuthService`        | Internal OAuth        | AWS IAM                                                                      | `POST /internal/v1/oauth/introspect`                                                                                                                                            |
| `SecondMemoryMcpService`          | External MCP          | OAuth bearer token with `memories:read` or `memories:write` per tool         | `POST /mcp`, `GET /.well-known/oauth-protected-resource/mcp`, and root metadata fallback                                                                                        |

The external NestJS APIs handle bearer authentication and allow configured HTTPS browser origins through CORS. External Memory and Ask send the Firebase token to User Service in a request signed with their Lambda execution role. OAuth Service also resolves Firebase tokens through User Service for consent and connected-app requests. User Service verifies the token and returns the stable `userId` and `tenantId` for that Firebase account. MCP Service does not accept Firebase tokens; it introspects OAuth access tokens through Internal OAuth and checks the canonical resource and tool scope. [Shared authentication code](../../packages/nest-auth/src/) · [User Service API](../../services/user-service/README.md)

Ask sends those resolved IDs in signed `x-user-id` and `x-tenant-id` headers when it calls Internal Memory. Integrations resolves identity through User Service and signs internal User Service and Memory calls. MCP Service sends the validated token's user and tenant IDs when it signs calls to Internal Memory. The execution roles grant endpoint invocation by ARN. External Memory can invoke User Service, Internal Memory can invoke User Service for credit operations, Ask can invoke User Service and Internal Memory, Integrations can invoke both internal endpoints, External OAuth can invoke the User Service internal identity endpoint, and External MCP can invoke Internal OAuth and Internal Memory. [MCP stack](../../infra/aws/lib/mcp-service-stack.ts) · [Integrations stack](../../infra/aws/lib/integrations-service-stack.ts) · [Memory stack](../../infra/aws/lib/memory-service-stack.ts) · [Ask stack](../../infra/aws/lib/ask-service-stack.ts) · [OAuth stack](../../infra/aws/lib/oauth-service-stack.ts)

## Data ownership and request flow

- **Memory Service** owns entries, embeddings, and the Prisma schema and migrations. Both Memory functions use the same PostgreSQL database, which is provisioned separately from the CDK app and accessed over verified TLS. Memory calls the configured embedding provider inline and uses pgvector to search 1536-dimensional embeddings. Search can fall back to keywords. Memory scopes queries by user and tenant. [Memory Service](../../services/memory-service/README.md) · [Prisma schema](../../services/memory-service/prisma/schema.prisma)
- **Ask Service** owns conversation state in its DynamoDB session table. It verifies session ownership and enforces a sliding expiry across Lambda execution environments. For an answer, Ask retrieves scoped memories and calls the configured OpenAI-compatible chat provider. Ending a session saves a summary through Internal Memory using the session ID as the idempotency key. [Ask Service](../../services/ask-service/README.md) · [Session store](../../services/ask-service/src/sessions/dynamo-session-store.ts)
- **User Service** owns the Firebase-to-internal identity mapping, daily credit balances, and charge records in `UserData`. Both functions share that table. The internal function can charge and refund credits. The stack retains the table and enables point-in-time recovery. [User Service stack](../../infra/aws/lib/user-service-stack.ts)
- **Integrations Service** owns Google connections, encrypted OAuth refresh tokens, OAuth state, Gmail sync state, Calendar selections, Calendar event mappings, and sync leases in `IntegrationData`. Refresh tokens are encrypted with a customer-managed KMS key. The service calls internal User Service for identity and credits and internal Memory to create, update, and delete provider-agnostic memories for Gmail and Calendar. [Integrations Service](../../services/integrations-service/README.md) · [Integrations stack](../../infra/aws/lib/integrations-service-stack.ts)
- **OAuth Service** owns pending authorization requests, single-use authorization codes, hashed access and refresh tokens, consent grants, DCR clients, and DCR rate-limit counters in `OAuthData`. The table has TTL, point-in-time recovery, and is retained on stack removal. External OAuth handles browser consent and connected-app APIs with Firebase authentication. Internal OAuth is IAM-only and gives the MCP service read-only token introspection. Raw codes and tokens are never stored or logged. [OAuth Service](../../services/oauth-service/README.md) · [OAuth stack](../../infra/aws/lib/oauth-service-stack.ts)
- **MCP Service** is stateless and owns no persistent data. It serves protected resource metadata, introspects tokens per request, and exposes `search_memories` and `create_memory` over JSON-only Streamable HTTP. Both tools call Internal Memory with the validated token context so external credit, search, and save rules stay in one place. [MCP Service](../../services/mcp-service/README.md) · [MCP stack](../../infra/aws/lib/mcp-service-stack.ts)

## Packaging and runtime configuration

Docker Buildx produces Linux Arm64 ZIPs for Memory, Ask, User Service, Integrations Service, OAuth Service, and MCP Service. External and Internal Memory use the same ZIP by default and can publish separate revisions. The Memory build generates Prisma Client and its native engine under `services/memory-service/prisma/generated` and verifies that the extracted ZIP can load them. On Lambda, Prisma connects on the first database query so the database handshake stays out of server startup. [Memory Dockerfile](../../infra/aws/memory-service.Dockerfile) · [Integrations Dockerfile](../../infra/aws/integrations-service.Dockerfile) · [OAuth Dockerfile](../../infra/aws/oauth-service.Dockerfile) · [MCP Dockerfile](../../infra/aws/mcp-service.Dockerfile) · [Memory app profiles](../../services/memory-service/src/app.module.ts)

The two Memory functions load the database URL and embedding API key from separate SSM Parameter Store `SecureString` values at startup. Ask loads its chat API key from a third parameter. Integrations loads the Google OAuth client secret and its integration LLM API key from fourth and fifth parameters. OAuth Service reads its issuer URL, canonical MCP resource, consent URL, and table name from CDK environment configuration. MCP Service reads the same canonical MCP resource, OAuth issuer, internal OAuth URL, and internal Memory URL. CDK scopes each execution role to the parameters and endpoints it needs. A credential change reaches a function when a fresh execution environment loads it. [Deployment and operations](../../infra/aws/README.md)

CDK caps each endpoint at five execution environments with one concurrent request per environment. Each Memory environment has a Prisma connection limit of one. [CDK stacks](../../infra/aws/lib/) · [Memory runtime configuration](../../services/memory-service/src/config/lambda-web.ts)

## Deployment and monitoring

GitHub Actions queues a deployment for each push to `main`. It builds the ZIPs, diffs the stacks, applies pending Prisma migrations, and deploys User Service, Memory, Ask, Integrations, OAuth Service, and MCP Service in dependency order. The stacks export internal endpoint URLs and ARNs for their callers. [Deployment workflow](../../.github/workflows/deploy-aws.yml) · [CDK app](../../infra/aws/bin/second-memory.ts)

CloudWatch alarms track HTTP 5xx responses and environment throttles for each endpoint. An optional SNS topic receives alarm notifications. External Memory's `GET /health` checks PostgreSQL and returns HTTP 503 if the probe fails. Ask's `GET /health` checks that its HTTP process is serving. Integrations exposes `GET /health` and loads its Google OAuth client secret before serving. OAuth Service exposes `GET /health` on both external and internal functions. MCP Service exposes `GET /health` and protected resource metadata. The operations guide covers smoke tests and revision rollback. [Deployment and operations](../../infra/aws/README.md)
