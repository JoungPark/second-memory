# 007 — MCP OAuth authorization server

Task 008 depends on this task. Implement and deploy it first.

## Epic

### User Story

As a Second Memory user, I want to connect an AI client through a Second Memory login and consent screen, so the client can use only the memory access I approve.

### Why it matters

ChatGPT and Claude expect OAuth when connecting to a remote MCP server. They cannot use Firebase ID tokens. Firebase remains the login provider; a separate OAuth service lets users approve specific AI clients without changing User Service or sharing their Second Memory credentials.

### In scope

- A new `services/oauth-service`.
- OAuth 2.1 authorization code flow with PKCE for public clients.
- Scopes: `memories:read` and `memories:write`.
- Client registration with Client ID Metadata Documents (CIMD) and Dynamic Client Registration (DCR) as fallback.
- A web consent page and a **Connected apps** list in Settings.
- Internal token introspection for the MCP service.

### Out of scope

- Changes to User Service, Memory Service, Ask, or Integrations.
- MCP tools and the MCP server (Task 008).
- `get_memory`, edit, and delete tools.
- OIDC, ID tokens, and `/userinfo`.
- Personal access tokens and a managed OAuth provider.

### Acceptance Criteria

- [x] OAuth Service is deployed to AWS with a public function and an IAM-only internal function.
- [x] User Service is unchanged. OAuth Service resolves users through its existing internal identity endpoint.
- [x] AI clients discover the authorization server and complete authorization code flow with PKCE `S256`.
- [x] CIMD works; clients without CIMD can register through DCR.
- [x] A signed-in user sees the client name and requested scopes, then approves or denies.
- [x] Issued tokens are bound to the configured MCP resource and approved scopes. Unknown resources and scopes are rejected.
- [x] Authorization codes are single-use and short-lived. Refresh tokens rotate, and reuse revokes the grant.
- [x] The internal introspection route returns the active grant's `userId`, `tenantId`, scopes, and resource. No public introspection route exists.
- [x] Revoking a connected app invalidates its access and refresh tokens immediately.
- [x] The production issuer URL serves discovery metadata and completes the full flow with an OAuth test client.

## Design document

### Architecture

- **`services/oauth-service`:** New NestJS service using the same public and internal Web Function pattern as User Service. The public function serves OAuth endpoints, consent APIs, and connected-app APIs. The internal function serves signed introspection. It owns authorization records, token issuance, and grants.
- **`apps/web`:** Owns Firebase login, the consent page, and **Settings → Connected apps**. It calls OAuth Service with the user's Firebase bearer token.
- **`services/user-service`:** No code changes. OAuth Service calls its existing IAM-only `POST /internal/v1/auth/resolve` endpoint to turn a Firebase ID token into `userId` and `tenantId`.
- **`services/mcp-service` (Task 008):** Validates opaque tokens through OAuth Service's internal introspection function. It never shares tokens with Memory Service.

```mermaid
sequenceDiagram
    participant Client as AI client
    participant OAuth as OAuth Service
    participant Web as Web consent page
    participant Firebase as Firebase
    participant User as User Service
    Client->>OAuth: GET /oauth/authorize (PKCE, resource, scopes)
    OAuth-->>Web: Redirect with pending request
    Web->>Firebase: Existing sign-in
    Web->>OAuth: Decision with Firebase ID token
    OAuth->>User: Internal identity resolve (signed)
    User-->>OAuth: userId, tenantId
    OAuth-->>Client: Redirect with code, state, iss
    Client->>OAuth: POST /oauth/token (code, verifier, resource)
    OAuth-->>Client: Opaque access token and refresh token
```

### Technical decisions

- Use a maintained OAuth library for protocol mechanics. Enable only authorization code and refresh token grants. Do not implement PKCE, code handling, or refresh rotation by hand.
- Support public clients only on the token endpoint with `token_endpoint_auth_method: "none"`. PKCE `S256` is mandatory.
- Accept only the canonical MCP resource from `OAUTH_MCP_RESOURCE_URL` and the two supported scopes. Bind both to authorization codes and tokens.
- Issue opaque tokens. Store only SHA-256 hashes. Use short-lived access tokens (15 minutes) and rotating refresh tokens (30 days).
- Include `iss` in authorization responses and advertise `authorization_response_iss_parameter_supported`.
- Fetch CIMD only over HTTPS from public addresses, with time and size limits. Reject redirect URIs that do not match client metadata exactly. Rate-limit DCR.
- Do not depend on `firebase-admin`. Consent and connected-app requests carry the Firebase ID token to OAuth Service, which resolves identity through User Service.
- Allow the web origin on the public function for `GET`, `POST`, `DELETE`, and `OPTIONS` with `Authorization` and `Content-Type` headers.

### Data design

Create a dedicated on-demand `OAuthData` DynamoDB table with point-in-time recovery, retained on stack removal, and TTL enabled. User Service's table is unchanged. The public function gets item read and write access. The internal function gets read-only access for introspection.

| Partition key              | Sort key               | Purpose                                                                                                            |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `OAUTHREQ#<id>`            | `REQ`                  | Pending authorization request: client, redirect URI, PKCE challenge, resource, scopes, expiry (10 minutes).        |
| `OAUTHCODE#<codeHash>`     | `CODE`                 | Single-use authorization code: grant, client, redirect URI, PKCE challenge, resource, scopes, expiry (60 seconds). |
| `OAUTHACCESS#<tokenHash>`  | `TOKEN`                | Access token lookup: grant ID, client, resource, scopes, expiry.                                                   |
| `OAUTHREFRESH#<tokenHash>` | `TOKEN`                | Refresh token lookup: grant ID, rotation state, expiry.                                                            |
| `USER#<userId>`            | `OAUTHGRANT#<grantId>` | Consent grant: client name, resource, approved scopes, status, timestamps, last used.                              |
| `USER#<userId>`            | `OAUTHACTIVE#<hash>`   | Pointer to the active grant for a user, client, and resource. Removed on revocation.                               |
| `OAUTHCLIENT#<clientId>`   | `CLIENT`               | DCR client metadata. CIMD clients are validated from their metadata URL.                                           |

- Every access-token introspection checks that the grant still exists and is active.
- Revoking a grant marks it revoked. Introspection rejects it immediately; expired records are removed by TTL.
- The web consent page lists grants by querying `USER#<userId>` for `OAUTHGRANT#` records.

### API specifications

| Route                                               | Behavior                                                                                                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/oauth-authorization-server`       | Publishes issuer, authorization and token endpoints, registration endpoint, supported scopes, `S256`, `none` token auth, revocation support, and CIMD support.                           |
| `GET /oauth/authorize`                              | Validates client, redirect URI, `response_type=code`, PKCE, resource, and scopes. Creates a pending request and redirects to the web consent page.                                       |
| `POST /oauth/token`                                 | Handles `authorization_code` and `refresh_token` grants. Requires `client_id` and matching `resource`. Returns `access_token`, `refresh_token`, `token_type`, `expires_in`, and `scope`. |
| `POST /oauth/register`                              | DCR fallback for public clients. Returns `client_id` and no secret.                                                                                                                      |
| `POST /oauth/revoke`                                | Revokes a token owned by the presented `client_id`.                                                                                                                                      |
| `GET /v1/oauth/authorizations/:requestId`           | Firebase-authenticated consent details: client name, scopes, resource.                                                                                                                   |
| `POST /v1/oauth/authorizations/:requestId/decision` | Firebase-authenticated `{ approve }`. Returns `{ redirectUrl }` containing code or `access_denied`, `state`, and `iss`.                                                                  |
| `GET /v1/oauth/grants`                              | Firebase-authenticated list of connected apps.                                                                                                                                           |
| `DELETE /v1/oauth/grants/:grantId`                  | Firebase-authenticated revoke. Returns `204`.                                                                                                                                            |
| `POST /internal/v1/oauth/introspect`                | IAM-only signed route on the internal function. Accepts `{ token }`. Never exposed publicly.                                                                                             |

Active introspection response:

```json
{
  "active": true,
  "userId": "uuid",
  "tenantId": "uuid",
  "clientId": "client-id",
  "scopes": ["memories:read"],
  "resource": "https://mcp.example.com",
  "expiresAt": "2026-12-28T12:15:00.000Z"
}
```

Inactive, expired, revoked, or unknown tokens return `{ "active": false }`.

### Web UI

- Add a public consent route that handles Firebase sign-in and shows the client name, redirect host, and scope descriptions.
- **Allow** returns the browser to the AI client. **Deny** returns `access_denied`.
- Add **Connected apps** to Settings with client name, granted scopes, connection date, and **Revoke**.
- Add OAuth Service client methods and URL configuration to the web app. Firebase login remains unchanged.

### Configuration and deployment

- Add `OAUTH_ISSUER_URL`, `OAUTH_MCP_RESOURCE_URL`, `OAUTH_CONSENT_URL`, and `CORS_ORIGINS` to OAuth Service configuration and `.env.example`.
- Pass User Service internal URL and endpoint ARN to OAuth Service, following the existing signed internal service configuration.
- Add `services/oauth-service`, its Dockerfile, build zip script, CDK stack, stack outputs, and deployment workflow entry.
- The OAuth stack owns the `OAuthData` table, public and internal functions, alarms, and invoke permission on the exact User Service internal endpoint.
- Export `OAuthServiceUrl`, `OAuthInternalUrl`, and `OAuthInternalEndpointArn`.
- Set `OAUTH_MCP_RESOURCE_URL` once Task 008's canonical MCP URL is known. This is a configuration change only.

### Verification and rollout

- **Automated tests:** PKCE rejection, redirect URI mismatch, unknown resource or scope, code expiry and reuse, refresh rotation and reuse revocation, introspection for each token state, grant revocation, CIMD validation, DCR limits, and User Service identity errors.
- **Manual check:** Use an OAuth test client against the deployed issuer. Approve and deny consent. Exchange the code, refresh it, and confirm revoked grants fail immediately.
- **Rollout:** Deploy OAuth Service and web together. User Service remains unchanged. Confirm the OAuth function can invoke User Service identity resolution and that the internal introspection function rejects unsigned requests.
- **Rollback:** Remove the web entry points and revoke active grants. The OAuth stack can then be removed without affecting User Service.
- **Docs:** Update the root, OAuth Service, user service, web, and AWS architecture READMEs. Never log authorization codes, tokens, or client secrets.

## Tasks

### 007-1 Scaffold OAuth Service and infrastructure

- [x] Add `services/oauth-service` with public and internal profiles, configuration, Dockerfile, build zip script, and workspace wiring.
- [x] Add the `OAuthData` table, public and internal Web Functions, least-privilege IAM, alarms, stack outputs, and deployment workflow entry.
- [x] Add the signed internal identity client for User Service `/internal/v1/auth/resolve`.
- [x] Verify build, lint, unit tests, stack synthesis, health endpoints, and rejection of unsigned internal requests.

### 007-2 Implement OAuth protocol endpoints

- [x] Add discovery metadata, CIMD validation, DCR fallback, authorization, token, and revocation routes.
- [x] Enforce PKCE `S256`, public clients only, exact redirect URIs, the MCP resource allowlist, and supported scopes.
- [x] Persist hashed codes and tokens with TTL. Enforce single-use codes, refresh rotation, and grant revocation on refresh reuse.
- [x] Verify success and failure cases for registration, authorization, code exchange, refresh, reuse, and revocation.

### 007-2-1 Create grants at code exchange

Complete before 007-3.

- [x] Stop creating or updating grants during approval. Store the identity and client details on the authorization code instead.
- [x] Bind codes to any existing active grant for the user, client, and resource. Create or update the grant only when the code is exchanged, in the same DynamoDB transaction as the token pair.
- [x] Prevent concurrent code exchanges from creating duplicate active grants.
- [x] Verify abandoned approvals create no grant, revoked grants reject bound codes, scope changes apply only after exchange, and failed exchanges leave no grant.

### 007-3 Add consent, grants, and introspection

- [x] Add consent details and approve/deny routes. Resolve the Firebase token through User Service and return the client redirect with code or error, `state`, and `iss`.
- [x] Add connected-app list and revoke routes.
- [x] Add the IAM-only introspection route returning active grant context, resource, scopes, and expiry.
- [x] Verify deny, approve, grant isolation, immediate revocation, inactive token states, and unsigned introspection rejection.

### 007-4 Build web consent and Connected apps

- [x] Add the public consent route with Firebase sign-in, client name, redirect host, scope descriptions, and allow/deny actions.
- [x] Add **Settings → Connected apps** with granted scopes and revoke.
- [x] Add shared OAuth contracts, web client methods, and OAuth Service URL configuration.
- [x] Verify the browser flow, denial, revocation, and unchanged existing login and Settings behavior.

### 007-5 Deploy and verify end to end

- [x] Deploy OAuth Service and web. Configure issuer, consent, CORS, and User Service internal access.
- [x] Run a test client through discovery, registration, consent, token exchange, refresh, revocation, and introspection checks.
- [x] Confirm logs contain no codes or tokens and the table TTL is enabled. Update affected READMEs and provide outputs for Task 008.
