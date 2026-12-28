# OAuth Service

OAuth 2.1 authorization server for connecting AI clients to Second Memory. [Task 007](../../docs/tasks/007-mcp-oauth-server.md) tracks the implementation.

The current scaffold provides health checks, public and internal profiles, an AWS stack, and the signed internal identity client for User Service. OAuth endpoints and consent APIs are added in later subtasks.

## Local development

Copy `.env.example` to `.env`, then start the service:

```sh
pnpm --filter @second-memory/oauth-service dev
```

Local requests use loopback port 3005. `GET /health` returns `{ "status": "ok", "service": "oauth-service" }`. Swagger UI is available at `/docs` in the local and public profiles.

`OAUTH_SERVICE_PROFILE` selects `public`, `internal`, or `local`. Local mode is the default outside AWS Lambda. Lambda defaults to `internal`; the public function sets `public`. The internal profile has no CORS or Swagger UI.

## Identity

`IdentityModule` provides the shared signed client for `POST /internal/v1/auth/resolve` on User Service. The endpoint resolves a Firebase ID token to `userId` and `tenantId` through the existing IAM-only transport.

## Tests

Run `pnpm --filter @second-memory/oauth-service test`. Tests cover health profiles, CORS and Swagger boundaries, Lambda Web address parsing, signed identity requests, and identity error mapping.

## AWS deployment

Build the Arm64 ZIP with `pnpm --filter @second-memory/aws build:zip:oauth`. The `SecondMemoryOAuthService` stack owns:

- The `OAuthData` DynamoDB table with TTL and point-in-time recovery.
- A public Web Function with application-managed endpoint authentication for browser and OAuth traffic.
- An internal Web Function with IAM authentication for introspection.

Stack outputs: `OAuthServiceUrl`, `OAuthServiceRevision`, `OAuthInternalUrl`, `OAuthInternalEndpointArn`, `OAuthInternalRevision`, and `OAuthDataTableName`.

Set `OAUTH_ISSUER_URL`, `OAUTH_MCP_RESOURCE_URL`, and `OAUTH_CONSENT_URL` in `infra/aws/.env` before synthesis. `OAUTH_ISSUER_URL` and `OAUTH_MCP_RESOURCE_URL` must be exact HTTPS origins. If the public endpoint URL is not known yet, deploy with an HTTPS placeholder, copy `OAuthServiceUrl` from the outputs, update `OAUTH_ISSUER_URL`, and deploy again.

Verify `GET /health` returns HTTP 200 on the public URL. Send an unsigned request to `OAuthInternalUrl/health` and confirm it returns HTTP 403. Verify the public function can invoke the configured User Service internal endpoint.
