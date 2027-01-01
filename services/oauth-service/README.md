# OAuth Service

OAuth 2.1 authorization server for connecting AI clients to Second Memory. [Task 007](../../docs/tasks/archive/007-mcp-oauth-server.md) tracks the implementation.

The service implements OAuth protocol endpoints, client discovery, DCR fallback, PKCE authorization requests and consent APIs, token exchange, refresh rotation, token revocation, connected-app management, and internal token introspection.

## Local development

Start DynamoDB Local and create the OAuth table once with dummy AWS credentials:

```sh
aws dynamodb create-table --endpoint-url http://localhost:8000 --region us-east-1 --table-name local-oauth-data --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE --billing-mode PAY_PER_REQUEST
```

Copy `.env.example` to `.env`, then start the service. Consent and connected-app requests also need User Service running on port 3003.

```sh
pnpm --filter @second-memory/oauth-service dev
```

Local requests use loopback port 3005. `GET /health` returns `{ "status": "ok", "service": "oauth-service" }`. Swagger UI is available at `/docs` in the local and external profiles.

`OAUTH_SERVICE_PROFILE` selects `external`, `internal`, or `local`. Local mode is the default outside AWS Lambda. Lambda defaults to `internal`; the external function sets `external`. The internal profile has no CORS or Swagger UI. It serves health and internal introspection only, while the external profile does not expose introspection.

## OAuth protocol

The service uses `@node-oauth/oauth2-server` for token grant mechanics and [DynamoDB](src/oauth/persistence/dynamo-oauth.store.ts) for persisted OAuth state. Each HTTP-facing feature service has one controller. Client resolution is exposed through the `OAuthClientResolver` port, while registration has its own service.

```text
src/oauth/
  discovery/      # authorization server metadata
  clients/        # CIMD/DCR resolution, registration, redirect URIs
  authorization/  # authorize request validation and pending request creation
  consent/        # consent details, approve/deny routes, and consent service
  grants/         # Firebase-authenticated connected-app routes
  introspection/  # IAM-only internal token introspection
  tokens/         # token exchange, refresh, and revocation
  library/        # @node-oauth/oauth2-server model adapter
  persistence/    # repository interface and DynamoDB storage
  shared/         # settings, contracts, constants, crypto, error responses
```

| Route                                               | Behavior                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/oauth-authorization-server`       | Discovery metadata for endpoints, scopes, `S256`, public clients, revocation, and CIMD.                             |
| `GET /oauth/authorize`                              | Validates a public client, exact redirect URI, `response_type=code`, PKCE `S256`, resource, and scopes.             |
| `POST /oauth/register`                              | Public-client DCR with a 10-per-hour per-address quota stored in DynamoDB. Returns `client_id` and no secret.       |
| `POST /oauth/token`                                 | Handles `authorization_code` and `refresh_token` grants with `client_id` and the canonical MCP resource.            |
| `POST /oauth/revoke`                                | Revokes an access token or the grant behind a refresh token when owned by the presented `client_id`.                |
| `GET /v1/oauth/authorizations/:requestId`           | Firebase-authenticated pending consent details: client name, scopes, resource, redirect URI and host, expiry.       |
| `POST /v1/oauth/authorizations/:requestId/decision` | Firebase-authenticated `{ approve }`; returns `{ redirectUrl }` with a code or `access_denied`, `state`, and `iss`. |
| `GET /v1/oauth/grants`                              | Firebase-authenticated list of active connected apps.                                                               |
| `DELETE /v1/oauth/grants/:grantId`                  | Firebase-authenticated revoke. Returns `204`, or `404` for an unknown or inactive grant owned by the user.          |
| `POST /internal/v1/oauth/introspect`                | IAM-only internal route accepting `{ token }`. Returns active grant context or `{ active: false }`.                 |

- CIMD client IDs are HTTPS metadata document URLs. The service fetches them with public-address checks, no redirects, a 3-second limit, and a 16 KiB size limit.
- DCR clients are public only with `token_endpoint_auth_method: "none"`. CIMD clients are accepted when `token_endpoint_auth_methods_supported` includes `"none"` (or the singular `token_endpoint_auth_method` is missing or `"none"`), and are treated as public clients. Unsupported grant types in CIMD metadata are ignored when `authorization_code` is present; DCR still rejects them.
- PKCE `S256` is mandatory. Redirect URIs must match registered metadata exactly.
- The configured `MCP_RESOURCE_URL` and the `memories:read` and `memories:write` scopes are the only accepted values. The resource must be the exact `/mcp` endpoint URI, including its path.
- Authorization codes expire after 60 seconds and are consumed once. Grants are created or updated only when a code is exchanged, in the same transaction as the token pair. Concurrent exchanges share one active grant. Authorized clients get 15-minute opaque access tokens and 30-day rotating refresh tokens. Only SHA-256 hashes are stored. Refresh reuse revokes the grant.
- The consent page opens at `OAUTH_CONSENT_URL?request_id=<id>` (the web app serves it at `/oauth/consent`). Viewing details does not consume the pending request; approving or denying consumes it once. Denial redirects with `access_denied`, `state`, and `iss`.
- Connected apps list only active grants for the signed-in user. Revocation marks the grant revoked immediately, so introspection and refresh reject its tokens.
- Introspection looks up the access token by SHA-256 hash, checks its expiry, and verifies its grant is still active. Raw tokens are never stored or logged.

## Identity

`IdentityModule` provides the shared signed client for `POST /internal/v1/auth/resolve` on User Service. The endpoint resolves a Firebase ID token to `userId` and `tenantId` through the existing IAM-only transport.

## Tests

Run `pnpm --filter @second-memory/oauth-service test`. Tests cover health profiles, CORS and Swagger boundaries, Lambda Web address parsing, MCP resource URI validation, signed identity requests, CIMD and DCR validation, authorization request failures, PKCE exchange, code reuse and expiry, grant creation at exchange, abandoned approvals, revoked bound codes, concurrent exchanges, consent details, approve and deny flows, connected-app isolation and revocation, introspection token states, refresh rotation and reuse revocation, token revocation, and DCR rate limits.

## AWS deployment

Build the Arm64 ZIP with `pnpm --filter @second-memory/aws build:zip:oauth`. The `SecondMemoryOAuthService` stack owns:

- The `OAuthData` DynamoDB table with TTL and point-in-time recovery.
- An external Web Function with application-managed endpoint authentication for browser and OAuth traffic.
- An internal Web Function with IAM authentication for introspection.

Stack outputs: `OAuthServiceUrl`, `OAuthServiceRevision`, `InternalOAuthServiceUrl`, `InternalOAuthServiceEndpointArn`, `InternalOAuthServiceRevision`, and `OAuthDataTableName`. Legacy `OAuthInternalUrl`, `OAuthInternalEndpointArn`, and `OAuthInternalRevision` outputs remain during migration.

Set `OAUTH_ISSUER_URL`, `MCP_RESOURCE_URL`, and `OAUTH_CONSENT_URL` in `infra/aws/.env` before synthesis. `OAUTH_ISSUER_URL` must be an exact HTTPS origin. `MCP_RESOURCE_URL` must be the exact HTTPS URI of the MCP endpoint, ending in `/mcp` with no trailing slash, query, or fragment. If the external endpoint URL is not known yet, deploy with an HTTPS placeholder, copy `OAuthServiceUrl` from the outputs, update `OAUTH_ISSUER_URL`, and deploy again. `OAUTH_DATA_TABLE_NAME` is set by the stack.

Verify `GET /health` returns HTTP 200 on the external URL. Verify `GET /.well-known/oauth-authorization-server` returns the configured issuer and endpoints. Send an unsigned request to `InternalOAuthServiceUrl/health` and confirm it returns HTTP 403. Verify the external function can invoke the configured User Service internal endpoint.
