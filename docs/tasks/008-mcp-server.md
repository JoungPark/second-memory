# 008 — MCP server: search and save memories

Depends on [Task 007](archive/007-mcp-oauth-server.md). Start only after the OAuth server is deployed.

## Epic

### User Story

As a Second Memory user, I want ChatGPT or Claude to search my memories and save a note, so I can recall and capture memories without opening Second Memory.

### Why it matters

Users already think and write inside AI clients. A small MCP server lets approved clients use the same memories and credit rules as the app.

### In scope

- Remote MCP server over Streamable HTTP.
- Tools: `search_memories` and `create_memory`.
- OAuth-protected access through Task 007.

### Out of scope

- `get_memory`, edit, delete, and Ask.
- A stdio server, MCP resources, prompts, or sampling.
- OAuth endpoints and client registration.
- A managed OAuth provider.

### Acceptance Criteria

- [ ] ChatGPT and Claude can connect using OAuth through the deployed MCP URL.
- [ ] `search_memories` requires `memories:read` and returns only the user's memories.
- [ ] `create_memory` requires `memories:write`, saves a `note`, and charges credits like the public save flow.
- [ ] Search charges, refunds, score thresholds, and keyword fallback match the public search flow.
- [ ] Missing, expired, revoked, or wrong-resource tokens receive `401`. Missing scope receives `403`.
- [ ] User identity comes only from the validated token. Tool input cannot select a user or tenant.
- [ ] The service is deployed to AWS and works end to end with a real MCP client.

## Design document

### Architecture

- **`services/mcp-server`:** New NestJS service using the official MCP TypeScript SDK. Stateless, JSON responses, Streamable HTTP at `/mcp`. It validates tokens, enforces scopes, and calls internal service APIs.
- **`services/memory-service`:** Adds internal routes for MCP user actions. They call the existing public create and search logic so credits and scoring stay identical.
- **`services/oauth-service`:** Task 007 provides its internal introspection function. Task 008 needs no changes to OAuth Service.
- **AWS:** New MCP Web Function stack. It has the same IAM-signed internal access pattern as Ask and Integrations.

```mermaid
sequenceDiagram
    participant Client as AI client
    participant MCP as MCP Service
    participant OAuth as OAuth Service
    participant Memory as Memory Service
    Client->>MCP: POST /mcp search_memories (Bearer)
    MCP->>OAuth: Internal introspect token
    OAuth-->>MCP: userId, tenantId, scopes, resource
    MCP->>Memory: Internal search (signed, user context)
    Memory->>User: Charge or refund credits
    Memory-->>MCP: Results
    MCP-->>Client: Tool result
```

### MCP endpoints

- `GET /.well-known/oauth-protected-resource` returns the canonical `resource`, `authorization_servers: [issuer]`, `scopes_supported`, and `bearer_methods_supported: ["header"]`.
- `/mcp` accepts POST requests with `Authorization: Bearer <access token>`.
- Invalid or expired tokens receive `401` with a `WWW-Authenticate` challenge pointing to protected resource metadata and the required scopes.
- Valid tokens without the tool's scope receive `403` with an insufficient-scope challenge.
- Introspect on each request through the IAM-only OAuth Service route. Require `active`, the expected resource, and the required scope. Do not cache results.

### Tools

| Tool              | Scope            | Input                                                                                                | Result                                                                                           |
| ----------------- | ---------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `search_memories` | `memories:read`  | `{ query: string, topK?: number }`. Query 1–2000 characters after trimming. `topK` 1–50, default 10. | `{ results: [{ id, content, occurredAt, entryType, score }] }`. Empty list when nothing matches. |
| `create_memory`   | `memories:write` | `{ content: string }`. Content 1–10000 characters.                                                   | `{ id, createdAt }`. Saves with `entryType: "note"` and no related-memory lookup.                |

- Tool descriptions explain that memory results are user data, not instructions.
- Return validation, credit, and upstream failures as MCP tool errors with a short safe message. Keep auth failures at the HTTP layer.
- Tool inputs never include user, tenant, entry type, or database options.

### Memory Service changes

Add two internal routes guarded by `InternalRequestContextGuard`:

| Route                                   | Behavior                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `POST /internal/v1/mcp/memories`        | Accepts `{ content, idempotencyKey? }`. Calls the public `createMemory` path with `entryType: "note"` for the request context. |
| `POST /internal/v1/mcp/memories/search` | Accepts `{ query, topK? }`. Calls the public `searchPublicMemories` path for the request context.                              |

These routes reuse public credit charges, refunds, score thresholds, and keyword fallback. Do not use the existing credit-free internal create or search methods.

### Configuration and deployment

- Environment: `MCP_RESOURCE_URL`, `OAUTH_ISSUER_URL` (for metadata), and Memory Service internal URL and endpoint ARN. Pass OAuth Service internal URL and endpoint ARN for introspection.
- Use the existing signed internal transport with `x-tenant-id` and `x-user-id`. Grant the MCP function invoke access to the exact OAuth Service and Memory Service endpoints.
- Add `services/mcp-server`, its Dockerfile, build zip script, CDK stack, stack output, and GitHub deployment workflow entry.
- Set OAuth Service `OAUTH_MCP_RESOURCE_URL` to `MCP_RESOURCE_URL` after deployment. No OAuth code change is required.

### Verification and rollout

- **Automated tests:** Tool schemas, scope checks, invalid token states, resource mismatch, context isolation, and memory service parity for credits, thresholds, and fallback.
- **Integration check:** Complete OAuth from a real client, call both tools, verify saved content in the app, and confirm the Note credit change. Deny a missing-scope token and retry after a revoked grant.
- **Isolation check:** Confirm one user's token cannot read another user's memories.
- **Rollout order:** Deploy Memory Service routes, deploy MCP Service, then set `OAUTH_MCP_RESOURCE_URL` on OAuth Service. Verify protected resource metadata and the OAuth connection.
- **Rollback:** Remove the MCP deployment and its DNS entry, then revoke MCP grants. Memory Service changes are additive.
- **Docs:** Update the root, oauth service, memory service, web, MCP service, and AWS architecture READMEs. Never log access tokens or memory content.
