# MCP Service

NestJS service for remote MCP clients. It exposes a stateless Streamable HTTP endpoint at `/mcp`, publishes OAuth protected resource metadata, and validates opaque access tokens through the internal OAuth Service.

## Run locally

Start OAuth Service on port `3005`, then run MCP Service. The defaults match the local OAuth endpoints.

```bash
# from repo root
pnpm install
pnpm build:packages
pnpm --filter @second-memory/mcp-service dev
```

MCP Service listens on port `3006` by default.

## Configuration

Set these in `.env` (see `.env.example`):

| Variable            | Local default               | Purpose                                                    |
| ------------------- | --------------------------- | ---------------------------------------------------------- |
| `PORT`              | `3006`                      | Local listen port                                          |
| `MCP_RESOURCE_URL`  | `http://127.0.0.1:3006/mcp` | Canonical MCP endpoint and token resource                  |
| `OAUTH_ISSUER_URL`  | `http://127.0.0.1:3005`     | Issuer returned in protected resource metadata             |
| `OAUTH_SERVICE_URL` | `http://127.0.0.1:3005`     | Internal OAuth Service origin used for token introspection |
| `AWS_REGION`        | none                        | Region used to sign internal requests in Lambda Web        |

On Lambda Web, all three URLs are required. `MCP_RESOURCE_URL` must be the exact HTTPS `/mcp` URI. The two service URLs must be exact HTTPS origins. Local HTTP is allowed only outside Lambda Web.

## Structure

- `src/mcp/mcp.controller.ts` and `src/mcp/mcp.service.ts` own the `/mcp` endpoint and MCP transport handling.
- `src/mcp/metadata` owns protected resource discovery.
- `src/mcp/auth` owns token introspection, identity, and scope enforcement.
- `src/mcp/settings` validates feature configuration.
- `src/mcp/tools` owns tool scope policy and, later, the tool implementations.

## Endpoints

- `GET /health` returns `{ "status": "ok", "service": "mcp-service" }`.
- `GET /.well-known/oauth-protected-resource/mcp` returns the canonical resource, OAuth issuer, supported scopes, and header bearer method. The root `/.well-known/oauth-protected-resource` path returns the same document.
- `POST /mcp` handles stateless MCP JSON-RPC requests with JSON responses. Every request requires a valid bearer token.
- `GET /mcp` and `DELETE /mcp` return `405` with `Allow: POST`.

Every POST introspects its token through `POST /internal/v1/oauth/introspect` without caching. Missing, inactive, malformed, or wrong-resource tokens receive `401` with a `WWW-Authenticate` challenge. A valid token without the called tool's scope receives `403` with an `insufficient_scope` challenge. Protocol methods such as `initialize`, `tools/list`, and `ping` need a valid token but no tool scope. Identity and scopes come only from the introspection response.

Tools are registered separately. The current scaffold advertises an empty tool list. The service never logs access tokens or request bodies.

## Tests

Run `pnpm --filter @second-memory/mcp-service test`. Tests cover metadata, health, method handling, token states, introspection errors, no-cache behavior, protocol methods, scope challenges, and token-derived identity.

## AWS packaging

`pnpm --filter @second-memory/aws build:zip:mcp` builds the Arm64 artifact at `infra/aws/dist/assets/mcp-service.zip` using [mcp-service.Dockerfile](../../infra/aws/mcp-service.Dockerfile). The CDK stack and deployment workflow entry are added with the MCP infrastructure task.
