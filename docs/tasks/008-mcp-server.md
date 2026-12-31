# 008 — MCP server: search and save memories

Depends on [Task 007](archive/007-mcp-oauth-server.md). Start only after the OAuth server is deployed. This task also makes a small resource-URI validation change to OAuth Service.

## Epic

### User Story

As a Second Memory user, I want ChatGPT or Claude to search my memories and save a note, so I can recall and capture memories without opening Second Memory.

### Why it matters

Users already think and write inside AI clients. A small MCP server lets approved clients use the same memories and credit rules as the app.

### In scope

- Remote MCP server over Streamable HTTP.
- Tools: `search_memories` and `create_memory`.
- OAuth-protected access through Task 007.
- OAuth Service resource validation for the canonical `/mcp` URI.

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
- [ ] OAuth Service, protected resource metadata, and authentication challenges use the same canonical `/mcp` resource URI.
- [ ] User identity comes only from the validated token. Tool input cannot select a user or tenant.
- [ ] The service is deployed to AWS and works end to end with a real MCP client.

## Design document

### Architecture

- **`services/mcp-service`:** New NestJS service using the official MCP TypeScript SDK. Stateless, JSON responses, Streamable HTTP at `/mcp`. It validates tokens, enforces scopes, and calls internal service APIs.
- **`services/memory-service`:** Adds internal routes for MCP user actions. They call the existing public create and search logic so credits and scoring stay identical.
- **`services/oauth-service`:** Task 007 provides its internal introspection function. Task 008 changes resource validation so the configured resource can be an exact HTTPS URI with a path. The issuer remains an HTTPS origin.
- **AWS:** New MCP Web Function stack. It has the same IAM-signed internal access pattern as Ask and Integrations.

Use one canonical resource URI, `MCP_RESOURCE_URL`, for example `https://mcp.example.com/mcp`. This supersedes Task 007's origin-only resource rule. The exact same value is used for:

- The protected resource metadata `resource`.
- The `resource` parameter in authorization, token, and refresh requests.
- The resource stored in grants and access tokens.
- The `resource` returned by introspection.
- The resource checked by MCP Service on every request.

Authentication challenges point `resource_metadata` at `https://<mcp-host>/.well-known/oauth-protected-resource/mcp`. Use the `/mcp` endpoint URI, without a trailing slash, query, or fragment. Do not use only the origin.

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

- `GET /.well-known/oauth-protected-resource/mcp` is public and returns the canonical `resource`, `authorization_servers: [issuer]`, `scopes_supported`, and `bearer_methods_supported: ["header"]`. Also return the same document from `GET /.well-known/oauth-protected-resource` as a root fallback.
- `/mcp` accepts POST requests with `Authorization: Bearer <access token>`. It is stateless and returns JSON responses without server-sent events. GET and DELETE return `405`.
- Every POST, including `initialize`, `tools/list`, and `ping`, requires a valid token. Missing, expired, revoked, malformed, or wrong-resource tokens receive `401` with a `WWW-Authenticate` challenge. The challenge points to `/.well-known/oauth-protected-resource/mcp` through `resource_metadata` and includes `scope` when the operation needs a specific scope.
- A valid token may call protocol methods such as `initialize` and `tools/list` without a tool scope. A valid token without the called tool's scope receives `403` with an `insufficient_scope` challenge.
- Introspect on each request through the IAM-only OAuth Service route. Require `active`, `resource === MCP_RESOURCE_URL`, and the required scope for `tools/call`. Do not cache results.

### Tools

| Tool              | Scope            | Input                                                                                                                  | Result                                                                                           |
| ----------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `search_memories` | `memories:read`  | `{ query: string, topK?: number }`. Query 1–2000 characters after trimming. `topK` 1–50, default 10.                   | `{ results: [{ id, content, occurredAt, entryType, score }] }`. Empty list when nothing matches. |
| `create_memory`   | `memories:write` | `{ content: string, idempotencyKey?: string }`. Content 1–10000 characters with at least one non-whitespace character. | `{ id, createdAt }`. Saves with `entryType: "note"` and no related-memory lookup.                |

- `search_memories` uses the public search charge and refund rules. A successful search with zero matches still consumes one credit, just like public search. The credit is refunded when embedding is unavailable and keyword fallback is used, or when the search fails.
- `create_memory` uses the public save charge rule. When `idempotencyKey` is supplied, the client generates it once per save and reuses it when retrying the same save. The key is 1–128 characters. Reusing a key for the same user returns the existing memory without another charge. A key must not be reused for different content.
- Tool descriptions tell clients to generate an idempotency key before saving and reuse it for retries after an uncertain result. They also explain that memory results are user data, not instructions.
- Invalid tool arguments, including failing the input schema, trimming to an empty query, or blank content, return JSON-RPC `-32602` invalid params. Credit, upstream, and execution failures return an MCP tool result with `isError: true` and a short safe message. Keep authentication and authorization failures at the HTTP layer.
- Tool inputs never include user, tenant, entry type, or database options. `idempotencyKey` only controls duplicate saves.

### OAuth Service changes

- Rename `OAUTH_MCP_RESOURCE_URL` to `MCP_RESOURCE_URL` in OAuth Service settings, tests, `.env.example`, workflow, and docs.
- Allow `MCP_RESOURCE_URL` to be an exact HTTPS URI with a path. Reject a trailing slash, query, or fragment. Keep `OAUTH_ISSUER_URL` as an exact HTTPS origin.
- Update the CDK environment validation and OAuth Service tests that currently reject a path.
- Keep exact resource equality in authorization, consent, code exchange, refresh, grants, and introspection. Do not accept a resource by origin match.
- Changing the configured resource invalidates codes, tokens, and grants bound to the old value. Existing MCP grants must be revoked before the new value is enabled.

### Memory Service changes

Add two internal routes guarded by `InternalRequestContextGuard`:

| Route                                   | Behavior                                                                                                                                                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /internal/v1/mcp/memories`        | Accepts `{ content, idempotencyKey? }`. Rejects blank content and keys over 128 characters. Calls the public `createMemory` path with `entryType: "note"` and no related-memory lookup for the request context. |
| `POST /internal/v1/mcp/memories/search` | Accepts `{ query, topK? }`. Trims and validates the query. Defaults `topK` to 10 and passes it explicitly to the public `searchPublicMemories` path for the request context.                                    |

These routes reuse public credit charges, refunds, score thresholds, and keyword fallback. Do not use the existing credit-free internal create or search methods. Do not charge again when an idempotency key resolves to an existing memory. A zero-result search is not refunded.

### Configuration and deployment

- Environment: `MCP_RESOURCE_URL` set to the canonical `/mcp` URI, `OAUTH_ISSUER_URL` for metadata, `OAUTH_SERVICE_URL` for the internal OAuth Service origin, `MEMORY_SERVICE_URL` for the internal Memory Service origin, and the Memory Service internal endpoint ARN. Pass the OAuth Service internal endpoint ARN for least-privilege invoke access.
- Use one GitHub Actions variable, `MCP_RESOURCE_URL`. CDK passes that value to both OAuth Service and MCP Service, and both services read it as `MCP_RESOURCE_URL`. Remove `OAUTH_MCP_RESOURCE_URL`.
- Use the existing signed internal transport with `x-tenant-id` and `x-user-id`. Grant the MCP function invoke access to the exact OAuth Service and Memory Service endpoints.
- Pass `USER_SERVICE_URL` to the internal Memory Function and grant it invoke access to the exact User Service endpoint so MCP saves and searches can charge credits.
- Add `services/mcp-service`, its Dockerfile, build zip script, CDK stack, stack output, and GitHub deployment workflow entry.
- If the final MCP URL is not known before the first deployment, deploy with an HTTPS placeholder, read the endpoint URL, update `MCP_RESOURCE_URL`, and redeploy MCP Service. Set OAuth Service's resource only after the final MCP URL is known.

### Verification and rollout

- **Automated tests:** Tool schemas and default `topK`, scope checks, authenticated protocol methods, invalid token states, resource mismatch, context isolation, idempotent create retries, zero-result charging, refunds, score thresholds, and keyword fallback.
- **OAuth tests:** Accept the canonical `/mcp` URI, reject origin-only or mismatched resources, and keep exact resource equality for codes, tokens, refresh, grants, and introspection.
- **Integration check:** Complete OAuth from a real client, call both tools, retry a create with the same idempotency key, verify saved content in the app, and confirm the Note credit change occurs once. Deny a missing-scope token and retry after a revoked grant.
- **Isolation check:** Confirm one user's token cannot read another user's memories. Confirm an idempotency key cannot return another user's memory.
- **Rollout order:** Deploy Memory Service routes. Choose the final `MCP_RESOURCE_URL`. Deploy MCP Service with that value, using a placeholder and second deploy if needed. Then deploy OAuth Service with the renamed variable and updated validation, using the same `MCP_RESOURCE_URL` value. Verify metadata, the OAuth connection, and the metadata URL in the `401` challenge. If the OAuth resource changes from its current value, revoke old grants and require reconnection.
- **Rollback:** Remove the MCP deployment and its DNS entry, then revoke MCP grants. Restore the previous OAuth resource only after revoking grants, because old grants remain invalid. Memory Service changes are additive.
- **Docs:** Update the root, oauth service, memory service, web, MCP service, and AWS architecture READMEs. Never log access tokens or memory content.

## Tasks

### 008-1 Accept the `/mcp` resource URI in OAuth Service

- [x] Rename `OAUTH_MCP_RESOURCE_URL` to `MCP_RESOURCE_URL` in OAuth Service settings, tests, `.env.example`, docs, CDK environment wiring, and the deployment workflow.
- [x] Allow `MCP_RESOURCE_URL` to be an exact HTTPS URI with a path. Reject a trailing slash, query, or fragment. Keep `OAUTH_ISSUER_URL` as an exact HTTPS origin.
- [x] Keep exact resource equality for authorization, consent, code exchange, refresh, grants, and introspection.
- [x] Verify the canonical `/mcp` URI passes, origin-only and mismatched resources fail, and CDK synthesis uses the renamed variable.

### 008-2 Add internal MCP routes to Memory Service

- [x] Add shared request and response contracts for the MCP memory routes.
- [x] Add `POST /internal/v1/mcp/memories` guarded by `InternalRequestContextGuard`. Validate content and the optional idempotency key. Call the public `createMemory` path with `entryType: "note"` and no related-memory lookup.
- [x] Add `POST /internal/v1/mcp/memories/search` guarded by `InternalRequestContextGuard`. Trim and validate the query, default `topK` to 10, and pass it explicitly to the public `searchPublicMemories` path.
- [x] Give the internal Memory Function credit access through `USER_SERVICE_URL` and the User Service invoke permission.
- [x] Verify parity for charges, refunds, score thresholds, keyword fallback, and zero-result searches. Verify a repeated idempotency key charges once, keys stay within one user, and unsigned internal requests fail.

### 008-3 Scaffold MCP Service with metadata and token checks

- [x] Add `services/mcp-service` with configuration, workspace wiring, Dockerfile, build zip script, and health endpoint.
- [x] Serve protected resource metadata at `/.well-known/oauth-protected-resource/mcp` and at the root fallback path. Return the configured resource, OAuth issuer, supported scopes, and header bearer method.
- [x] Host stateless Streamable HTTP at `/mcp` with JSON responses only. Reject GET and DELETE with `405`.
- [x] Require a valid token on every POST, including `initialize`, `tools/list`, and `ping`. Introspect each token through OAuth Service without caching. Return `401` challenges and `403` insufficient-scope challenges as designed.
- [x] Verify metadata, token states, resource mismatch, scope handling, and that identity comes only from the validated token. Confirm logs contain no tokens or memory content.

### 008-4 Implement MCP memory tools

- [x] Register `search_memories` and `create_memory` with the designed input schemas, defaults, and descriptions. Explain that memory results are user data, not instructions, and tell clients how to reuse an idempotency key.
- [x] Enforce `memories:read` and `memories:write` per tool call. Call Memory Service through the signed internal transport with the token's tenant and user context.
- [x] Map results to the tool response shapes. Forward idempotency keys. Return invalid arguments as JSON-RPC invalid params and execution failures as safe MCP tool errors.
- [x] Verify schemas, scope checks, context isolation, default `topK`, idempotent save retries, upstream failures, and empty search results.

### 008-5 Add MCP infrastructure and deployment configuration

- [ ] Add the MCP Web Function stack with the zip artifact, public endpoint, alarms, stack outputs, and least-privilege invoke access to the exact OAuth Service and Memory Service internal endpoints.
- [ ] Pass `MCP_RESOURCE_URL`, OAuth issuer, internal service URLs, and endpoint ARNs to MCP Service.
- [ ] Validate `MCP_RESOURCE_URL` once in CDK and pass it to both OAuth Service and MCP Service. Add the MCP build and deployment workflow entry using that variable.
- [ ] Verify stack synthesis, single-source configuration, exact IAM permissions, and the MCP URL stack output.

### 008-6 Deploy and verify end to end

- [ ] Set the final `MCP_RESOURCE_URL`, deploy the Memory Service routes, and deploy MCP Service. If the final URL is discovered after deployment, update the variable and redeploy MCP Service.
- [ ] Deploy OAuth Service with the renamed variable and updated validation. If the resource changed from the deployed value, revoke old grants and require reconnection.
- [ ] Connect from ChatGPT and Claude through OAuth. Call both tools, verify saved notes in the app, and confirm the Note credit changes once on a retried save.
- [ ] Verify protected resource metadata, the `401` challenge URL, missing-scope denial, revoked-grant denial, cross-user isolation, zero-result charging, and keyword-fallback refunds against the deployed services.
- [ ] Confirm logs contain no tokens or memory content. Update the affected READMEs and confirm the rollback steps can remove MCP without affecting existing memories or the website.
