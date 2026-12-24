# 004 — Gmail integration: link accounts and capture labelled email memories

## Epic

### User Story

As a Second Memory user, I want to connect my Gmail account and capture emails that I label `second-memory`, so useful information becomes searchable memory without me rewriting it by hand.

### Why it matters

Second Memory only helps when meaningful information gets captured. Some of that information arrives by email. Reading selected labelled mail removes manual work while keeping capture under the user's control.

The user chooses exactly what is captured by applying a Gmail label. Second Memory does not scan the inbox or run classification on every incoming email.

### Use Cases

- **Case 1: Link Gmail**
  - _User action:_ Opens the **Integrations** screen, chooses **Connect Gmail**, and completes Google consent.
  - _App response:_ Returns to the Integrations screen and shows the linked Gmail with a connected status. The user can link more than one Gmail account. Linking the same Gmail again within the same Second Memory account updates the existing connection instead of creating a duplicate.
- **Case 2: Shared Gmail across Second Memory accounts**
  - _User action:_ Another Second Memory user links the same Gmail account.
  - _App response:_ Allows it with an independent connection and separate refresh token. Each user captures labelled email into their own private memory space. Disconnecting or revoking one user's connection does not affect the other user.
- **Case 3: Reconnect an expired grant**
  - _User action:_ Clicks **Sync now** or **Reconnect** after the Google grant expired or was revoked.
  - _App response:_ Marks the connection `needs_reauth`. The UI offers **Reconnect**. Reconnecting updates the same connection and keeps existing memories.
- **Case 4: Disconnect Gmail**
  - _User action:_ Chooses **Disconnect** on a linked Gmail.
  - _App response:_ Removes the connection and revokes access at Google. Existing memories remain until the user deletes them in Second Memory.
- **Case 5: Missing label**
  - _User action:_ Clicks **Sync now** before creating the Gmail label.
  - _App response:_ Does not read any mail. Shows an instruction to create a Gmail label named `second-memory`, apply it to emails, and sync again.
- **Case 6: Manual sync of labelled email**
  - _User action:_ Applies the `second-memory` label to emails and clicks **Sync now**.
  - _App response:_ Reads a bounded batch of labelled emails. Summarizes each into a memory with the integration service's LLM and embeds it. Shows how many emails were captured, skipped, and left for later, plus the new memories.
- **Case 7: Repeat sync does not duplicate**
  - _User action:_ Clicks **Sync now** again without new labelled email.
  - _App response:_ Skips already processed messages. Does not call the LLM or charge credits again.
- **Case 8: Insufficient Ask credits**
  - _User action:_ Syncs when no Ask credits remain, or runs out during a batch.
  - _App response:_ Stops cleanly and keeps already captured memories. Shows how many emails remain and when Ask credits reset. The next sync resumes from the remaining emails.
- **Case 9: Label removed**
  - _User action:_ Removes `second-memory` from an email.
  - _App response:_ Future syncs ignore that email. Memories already created stay until the user deletes them.

### Out of scope

- Scheduled polling, Gmail `watch`, and Pub/Sub push.
- Reading unlabelled email or scanning the whole inbox.
- LLM classification of incoming email.
- Creating Gmail labels or requesting `gmail.modify`.
- Deleting memories automatically when a label is removed.
- Recreating or protecting a memory that the user deleted while the label is still applied.
- Attachments and attachment text.
- User-selected label names. The label name is fixed to `second-memory`.
- Updating an existing memory when an email changes.
- Google Calendar and other providers.
- Mobile linking UI.

### Acceptance Criteria

- [ ] A new `services/integrations-service` owns Google connections, OAuth, encrypted refresh tokens, Gmail sync, per-message sync state, and LLM summarization.
- [ ] User Service keeps identity and credit ownership. Memory Service stays provider-agnostic.
- [ ] Web has a dedicated **Integrations** screen that lists linked Gmail accounts and supports **Connect Gmail**, **Reconnect**, and **Disconnect** for multiple accounts.
- [ ] Refresh tokens and access tokens are never returned to clients or written to logs.
- [ ] OAuth uses a Web application client, backend callback, PKCE, and single-use state bound to the signed-in user.
- [ ] Linking requests `openid email` and `gmail.readonly` with `access_type=offline` and `prompt=consent`. The link fails when no refresh token or no `gmail.readonly` grant is returned.
- [ ] Multiple Second Memory users can link the same Gmail account. Each user has an independent connection, refresh token, and private memory space.
- [ ] Linking the same Gmail again within one Second Memory user updates the existing connection instead of creating a duplicate.
- [ ] A failed refresh (`invalid_grant`) marks the connection `needs_reauth`. Reconnecting reuses the same connection and preserves existing memories and sync state.
- [ ] Manual sync reads only emails carrying the `second-memory` label. A missing label shows the setup instruction and reads no email.
- [ ] Sync processes a bounded batch. Already processed messages are skipped without an LLM call or credit charge.
- [ ] The integration service summarizes each captured email through its own OpenAI-compatible provider configuration and stores the result through internal Memory as an `email` entry.
- [ ] Each captured email charges one `integration_memory` Ask credit. Failed work refunds the charge. Retries do not double-charge or create duplicate memories.
- [ ] Insufficient Ask credits stop the sync cleanly with remaining emails available for the next sync.
- [ ] Captured email memories are stored with a Gmail source reference and are searchable and usable in Ask.
- [ ] The Integrations screen shows sync results, credit exhaustion guidance, reconnect guidance, and the newly captured memories.

## Design document

### Architecture and diagrams

- **`services/integrations-service`:** New NestJS service. Owns Google connections, OAuth, encrypted refresh tokens, Gmail API access, label resolution, email text extraction, LLM summarization, sync orchestration, and per-message state. Shared code is kept source-agnostic so another provider can reuse it later.
- **`services/user-service`:** No new routes. Continues to resolve Firebase identities and charge/refund credits through existing internal routes. Accepts the new `integration_memory` credit kind through `CREDIT_ACTION_KINDS`.
- **`services/memory-service`:** Reuses `POST /internal/v1/memories` for capture and embedding. Accepts the new `email` entry type on internal create, list, and search filters.
- **`packages/shared-types`:** Adds connection contracts, extends `EntryType` with `email`, and adds `integration_memory` to `CREDIT_ACTION_KINDS`.
- **`packages/nest-auth` and `packages/nest-internal-api`:** Reused for Firebase authentication and signed internal calls.
- **`packages/nest-credits`:** Reused for Ask credit charge and refund calls.
- **`packages/client-sdk`:** Adds `IntegrationsApiClient`.
- **`apps/web`:** Adds a dedicated Integrations screen for connection management, sync controls, result messages, and captured-memory display.
- **AWS:** New `SecondMemoryIntegrations` stack with one Lambda Web Function, an `IntegrationData` DynamoDB table, a KMS key, SSM access for the Google client secret, and alarms.

```mermaid
sequenceDiagram
    participant Web as Web app
    participant Int as Integrations Service
    participant Google as Google OAuth
    participant DB as IntegrationData
    participant KMS as KMS

    Web->>Int: POST /v1/connections/google/start (Firebase)
    Int->>DB: Store single-use state and PKCE verifier (TTL)
    Int-->>Web: authorizationUrl
    Web->>Google: Consent (openid email gmail.readonly, offline)
    Google->>Int: GET /v1/connections/google/callback
    Int->>DB: Consume state
    Int->>Google: Exchange code and read userinfo
    Int->>KMS: Encrypt refresh token
    Int->>DB: Write connection and user-scoped Google link item
    Int-->>Web: Redirect to Integrations screen with result
```

```mermaid
sequenceDiagram
    participant Web as Web app
    participant Int as Integrations Service
    participant User as User Service
    participant Gmail as Gmail API
    participant LLM as OpenAI-compatible LLM
    participant Mem as Memory Service
    participant DB as IntegrationData

    Web->>Int: POST /v1/integrations/gmail/sync { connectionId }
    Int->>DB: Load connection and acquire sync lease
    Int->>Gmail: Refresh token, resolve label, list and fetch messages
    loop Up to the batch limit
        Int->>DB: Read per-message state
        Int->>User: Charge one integration_memory Ask credit
        Int->>LLM: Summarize email into memory text
        Int->>DB: Save generated memory text
        Int->>Mem: POST /internal/v1/memories (entryType email, idempotency key, source URL)
        Int->>DB: Mark message done with memory ID
    end
    Int-->>Web: Counts, status, and captured memories
```

### Database design

#### DynamoDB `IntegrationData`

New table owned by the integration service. Same `pk`/`sk` pattern as `UserData`. On-demand billing, point-in-time recovery, retained on stack deletion.

| Key                                                            | Fields and purpose                                                                                                                                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `USER#<userId>` / `CONNECTION#<connectionId>`                  | Connection record: `connectionId`, `provider: "google"`, `providerAccountId` (Google `sub`), `email`, `scopes`, `refreshTokenCiphertext`, `refreshTokenKeyId`, `status`, `linkedAt`, `updatedAt`. Holds no access token.         |
| `USER#<userId>` / `GOOGLE#<sub>`                               | User-scoped Google link item: `connectionId`. Written in the same transaction as the connection. Prevents duplicate connections for the same user and Google account. Other users can link the same Google account.              |
| `STATE#<state>` / `STATE`                                      | OAuth state: `userId`, `tenantId`, `kind` (`link` or `reconnect`), optional `connectionId`, `codeVerifier`, `expiresAt`. DynamoDB TTL is set to `expiresAt`. The callback also checks expiry and deletes the item conditionally. |
| `USER#<userId>` / `ITEM#gmail#<providerAccountId>#<messageId>` | Gmail message processing record: `status` (`pending`, `summarized`, `done`, `failed`), `chargeId`, `generatedContent`, `memoryId`, `subject`, `sender`, `occurredAt`, `lastError`, `updatedAt`.                                  |
| `USER#<userId>` / `SYNC#gmail#<providerAccountId>`             | Per-connection sync lease: `leaseId`, `expiresAt`. Prevents overlapping manual sync runs.                                                                                                                                        |

- The provider account `sub` is part of Gmail message keys so a Gmail reconnect keeps skip and billing state.
- User ID is the partition key, so accounts are isolated.
- Disconnect removes the connection and the user's Google link item. Other users' connections to the same Google account are unaffected. Existing message records and memories remain. Memories stay until the user deletes them.
- Connection status values: `active`, `needs_reauth`, `revoked`.

#### Refresh-token encryption

- Use a customer-managed symmetric KMS key in the integrations stack.
- Encrypt the refresh token with encryption context containing `userId`, `provider`, `providerAccountId`, and `connectionId`.
- Store ciphertext and `refreshTokenKeyId` on the connection record.
- The service role has `Encrypt` and `Decrypt`. Linking needs encrypt, disconnect revoke needs decrypt, and sync needs both.
- Never store or log access tokens. Never log refresh tokens, authorization codes, or client secrets.

#### Memory Service

- No Prisma migration. `entries.entry_type` is a string.
- Internal create accepts `entryType: "email"`.
- List and search filters accept `email`.
- Duplicate protection uses the existing unique constraint on `(tenantId, userId, idempotencyKey)`.
- Idempotency key format: `gmail:<providerAccountId>:<messageId>`.
- `sourceReferences` contains the Gmail URL `https://mail.google.com/mail/u/0/#all/<messageId>`.
- `occurredAt` uses the email date.
- Internal Memory capture does not charge a Note credit. The integration service charges one Ask credit per summarized email before calling the LLM.

#### Credits

- Add `integration_memory` to `CREDIT_ACTION_KINDS`.
- User Service already maps every non-`capture` kind to the Ask balance. No new credit balance or route is needed.
- Charge one Ask credit per email that reaches LLM summarization.
- Use a stable `chargeId` saved in the message record before charging. Retries reuse the saved state and never create a second charge for the same successful work.

### API specifications

All public routes use `Authorization: Bearer <Firebase ID token>` unless stated otherwise. All internal calls use AWS IAM-signed requests through `nest-internal-api` with `x-user-id` and `x-tenant-id`.

#### `POST /v1/connections/google/start`

- **Auth:** Firebase guard.
- **Request:**

```json
{
  "connectionId": "optional-uuid-for-reconnect"
}
```

- **Validation:** `connectionId` is optional. When present, it must belong to the caller and refer to a Google connection.
- **Behaviour:**
  - Creates a random state value and PKCE verifier.
  - Stores state with a 10-minute expiry.
  - Builds the Google authorization URL with scopes `openid email https://www.googleapis.com/auth/gmail.readonly`.
  - Uses `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`, and the registered callback URI.
- **Response (`200`):**

```json
{
  "authorizationUrl": "https://accounts.google.com/o/oauth2/v2/auth?..."
}
```

- **Errors:** `400` invalid body, `404` unknown or unowned `connectionId`, `401` invalid Firebase token.

#### `GET /v1/connections/google/callback`

- **Auth:** None. Protected by single-use state.
- **Query:** `code`, `state`, optional `error`.
- **Behaviour:**
  - Rejects missing, expired, reused, or unknown state.
  - Handles denied consent.
  - Exchanges the code using the stored PKCE verifier, client ID, client secret from SSM, and registered redirect URI.
  - Requires a refresh token and the `gmail.readonly` scope in the grant.
  - Reads the Google account `sub` and email from userinfo.
  - Creates or updates the connection transactionally with the user's Google link item. A different user linking the same Google account gets a separate connection and own refresh token.
  - Redirects to the configured web app return URL's `/integrations` route with a result parameter, for example `/integrations?result=connected`.
- **Result values:** `connected`, `reconnected`, `denied`, `missing_scope`, `missing_refresh_token`, `invalid_state`, `error`.
- **Response:** Always a `302` redirect to the configured web URL. Never JSON. Never tokens.

#### `GET /v1/connections`

- **Auth:** Firebase guard.
- **Response (`200`):**

```json
{
  "connections": [
    {
      "id": "uuid",
      "provider": "google",
      "email": "user@gmail.com",
      "scopes": ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"],
      "status": "active",
      "linkedAt": "2026-12-23T01:00:00.000Z",
      "updatedAt": "2026-12-23T01:00:00.000Z"
    }
  ]
}
```

- Never returns tokens.

#### `DELETE /v1/connections/{connectionId}`

- **Auth:** Firebase guard.
- **Behaviour:** Verifies ownership. Attempts Google token revocation. Deletes the connection and the caller's Google link item. Other users' connections to the same Google account are unaffected. Does not delete captured memories or Gmail message records.
- **Responses:** `204` on success, `404` when the connection is absent or not owned. Google revocation failure is logged without secrets and does not block local deletion.

#### `POST /v1/integrations/gmail/sync`

- **Auth:** Firebase guard.
- **Request:**

```json
{
  "connectionId": "uuid"
}
```

- **Behaviour:**
  1. Load the owned connection and check status.
  2. Acquire the per-connection sync lease. Return `409 SYNC_IN_PROGRESS` when another sync holds it.
  3. Refresh the Google access token. Mark `needs_reauth` on `invalid_grant`.
  4. Resolve the `second-memory` label. Return `label_missing` when absent.
  5. List labelled messages and process up to the configured batch limit (initial default `5`) sequentially.
  6. Skip messages whose record is `done`.
  7. For each remaining message: charge one `integration_memory` Ask credit, summarize with the LLM, save generated content, capture through internal Memory with idempotency, mark done.
  8. Stop cleanly on insufficient Ask credits and leave remaining messages for the next sync.
- **Response (`200`):**

```json
{
  "connectionId": "uuid",
  "status": "completed",
  "scanned": 8,
  "captured": [
    {
      "memoryId": "uuid",
      "subject": "Invoice for January",
      "sender": "billing@example.com",
      "occurredAt": "2026-12-20T10:00:00.000Z",
      "preview": "Short excerpt of the generated memory",
      "sourceUrl": "https://mail.google.com/mail/u/0/#all/18c2..."
    }
  ],
  "skipped": 3,
  "remaining": 0,
  "stoppedReason": null
}
```

- `status` values: `completed`, `label_missing`, `insufficient_credits`.
- `stoppedReason` values: `null`, `batch_limit`, `insufficient_credits`.
- For `insufficient_credits`, include `askRemaining: 0` and `resetsAt`.
- **Errors:**
  - `400` invalid body.
  - `401` invalid Firebase token.
  - `404` unknown or unowned connection.
  - `409` `NEEDS_REAUTH` when the connection must be reconnected.
  - `409` `SYNC_IN_PROGRESS` when a sync lease is active.
  - `503` transient credit, Google, LLM, or Memory failure. Already completed messages stay captured. The next sync retries unfinished work.

#### Existing internal contracts used

- `POST /internal/v1/credits/charge` with `{ "chargeId": "uuid", "kind": "integration_memory" }`.
- `POST /internal/v1/credits/refund` with `{ "chargeId": "uuid" }`.
- `POST /internal/v1/memories`:

```json
{
  "entryType": "email",
  "content": "Generated standalone memory text",
  "occurredAt": "2026-12-20T10:00:00.000Z",
  "sourceReferences": ["https://mail.google.com/mail/u/0/#all/18c2..."],
  "idempotencyKey": "gmail:1234567890:18c2..."
}
```

### Technical decisions

- **One integration service, provider modules:** Start with one deployed `integrations-service` containing a `gmail` module and shared Google code. Do not deploy one service per provider yet. Future providers add modules in the same service.
- **Integration service owns refresh tokens:** Keeps provider-specific OAuth next to provider code. User Service stays identity and credits. Trade-off: the integration service holds long-lived credentials. Mitigate with KMS encryption, encryption context, scoped IAM, and no token logging.
- **Connection means Google account:** A connection stores the Google account identity and granted scopes, not Gmail-only fields. A future Calendar module reuses the same connection and adds `calendar.readonly` through incremental consent. Gmail-specific state is keyed by integration name.
- **Shared Gmail accounts are allowed across users:** The same Google account can link to multiple Second Memory users. Each user has an independent connection, encrypted token, and memory space. Google consent controls who can grant access, and per-user keys prevent cross-user data leakage. Trade-off: a shared mailbox can be captured into multiple private memory spaces. That is acceptable.
- **Web redirect flow, not popup:** Works on all browsers and matches the later mobile system-browser flow. The client starts the flow through an authenticated POST because a browser redirect cannot send a Firebase bearer token.
- **KMS Encrypt and Decrypt on one function:** A separate decrypt-only worker adds deployment complexity for little gain now. Encryption protects data at rest and the IAM policy limits key use to this service role.
- **Testing-mode expiry is a normal state:** Refresh tokens in Google Testing mode expire after 7 days. Any `invalid_grant` marks `needs_reauth`. Reconnect updates the same connection and keeps message state and memories.
- **Manual sync only:** No scheduler, queue, event bus, polling, or push. Bounded batches and per-message records make manual sync simple and resumable. No `historyId` cursor is stored. Listing labelled messages and skipping processed message IDs is enough for manual sync.
- **LLM in the integration service:** The service has its own OpenAI-compatible provider config, model, and SSM API key parameter. Summarization does not depend on Ask Service. The extraction prompt treats email content as untrusted data and forbids following instructions found in email.
- **Ask credits cover LLM and embedding:** Charge one `integration_memory` Ask credit per email before summarization. Embedding happens inline during internal Memory capture.
- **Retry and billing safety:** Per-message records store charge ID and generated text. A retry after LLM or Memory failure resumes from saved state instead of summarizing or charging again. Confirmed failures refund the charge. Ambiguous Memory failures retry the idempotent Memory write.
- **Concurrent sync protection:** A conditional per-connection lease prevents double-click or multi-tab syncs from processing the same message and charging twice. The lease expires so stale failures do not block later syncs.
- **Read-only Gmail scope:** Never request `gmail.modify`. Users create and apply the label. Missing labels show instructions.
- **Scope checks shared with future modules:** Granted scopes are stored per connection. Each module checks its required scope and reports authorization needs without changing connection storage.
- **Prompt and content bounds:** Email text sent to the LLM is capped. Attachments are ignored. Plain text is preferred; HTML is stripped. Empty LLM output fails the message and refunds the credit.

### Verification and rollout

- **Unit coverage:**
  - Connection record encode/decode, user-scoped duplicate link reuse, cross-user shared Gmail linking, and reconnect behavior.
  - OAuth state single use, expiry, ownership on reconnect, and callback result mapping.
  - Missing refresh token, missing scope, and Google token revocation.
  - Gmail label resolution and missing label.
  - Plain-text, HTML fallback, empty body, and attachment handling.
  - Token refresh success, rotated token storage, and `invalid_grant` to `needs_reauth`.
  - Sync orchestration: batch limit, skip done, insufficient credits, refund paths, retry without double charge, concurrent lease, and memory idempotency.
  - Memory `email` entry validators and credits `integration_memory` mapping to the Ask balance.
- **Manual end-to-end check:**
  1. Link a Gmail test account via the Integrations screen and see it listed there. Link the same Gmail again and confirm the existing connection is updated, not duplicated.
  2. Link the same Gmail from a second Second Memory account. Confirm it succeeds with an independent connection and separate memories.
  3. Sync without the label and see the label instruction.
  4. Create `second-memory`, apply it to two emails, and sync. Confirm two memories appear and are searchable and usable in Ask.
  5. Sync again. Confirm no new memories and no credit charge.
  6. Remove the label from one email and sync. Confirm it is not recaptured and existing memory remains.
  7. Run with zero Ask credits. Confirm partial result, remaining count, reset guidance, and resume after reset.
  8. Revoke access in the Google account and sync. Confirm `needs_reauth`, Reconnect flow, and existing memories preserved.
  9. Disconnect and confirm the connection is removed and Google access is revoked.
- **Rollout order:**
  1. Build shared packages.
  2. Deploy User Service with the new credit kind.
  3. Deploy Memory Service with `email` entry type support.
  4. Deploy the Integrations stack.
  5. Deploy the web app with `NEXT_PUBLIC_INTEGRATIONS_API_URL`.
- **Rollback:**
  - Hide or disable the Integrations screen in a web deployment first.
  - The Integrations stack can remain without client traffic. Its table is retained.
  - User Service and Memory Service changes are additive and safe to leave deployed.
- **Monitoring:**
  - Reuse existing endpoint 5xx and throttle alarms.
  - Log sync outcome counts and error codes only. Do not log email bodies, subjects, tokens, or secrets.

## Tasks

### 004-1 Scaffold integrations service

- [x] Create `services/integrations-service` as a NestJS workspace named `@second-memory/integrations-service`, following the structure of `services/ask-service`.
- [x] Add `main.ts`, `app.module.ts`, `app-http.ts`, `config/configuration.ts`, `config/lambda-web.ts`, and `health/health.controller.ts`.
- [x] Add dependency setup for `@second-memory/nest-auth`, `@second-memory/nest-internal-api`, `@second-memory/shared-types`, AWS SDK DynamoDB, KMS, and SSM.
- [x] Add `.env.example`, local default port `3004`, and a README covering local setup and required Google Cloud configuration.
- [x] Verify with `pnpm --filter @second-memory/integrations-service build`, lint, and the workspace health test.

### 004-2 Add connection storage, state store, and token encryption

- [x] Add connection, user-scoped Google link, and OAuth state item types and strict DynamoDB encode/decode helpers in `connections/connection-record.ts` and `dynamo-connections-store.ts`.
- [x] Add `dynamo-state-store.ts` with create, expiry check, and conditional single-use delete.
- [x] Add transactional writes for the connection plus the user-scoped Google link item. Reuse the existing connection for the same user and allow separate connections when another user links the same Google account.
- [x] Add `connections/token-cipher.ts` using KMS Encrypt/Decrypt with encryption context for user, provider, Google account, and connection.
- [x] Verify with unit tests for decode validation, same-user duplicate link reuse, cross-user shared Gmail links, state reuse and expiry, encryption context usage, and reconnect updating the same connection ID.

### 004-3 Implement Google OAuth and connection routes

- [x] Add shared connection contracts to `packages/shared-types`: provider, status, `ConnectionSummary`, list response, start request, and start response.
- [x] Add `connections/google-oauth.client.ts`: authorization URL builder with PKCE, code exchange, userinfo lookup, and token revocation.
- [x] Add `connections.controller.ts` and service methods for start, callback, list, and delete.
- [x] Require refresh token and `gmail.readonly` at callback. Map all callback failures to redirect result values. Redirect only to the configured web return URL.
- [x] Enforce ownership on list, reconnect, and delete. Never return token fields.
- [x] Verify with unit tests for routes, auth, validation, redirect result mapping, scope and refresh-token failures, same-user link reuse, shared Gmail across users, and disconnect revocation flow.

### 004-4 Add integrations AWS stack and deployment wiring

- [x] Add `infra/aws/lib/integrations-service-stack.ts` with the `IntegrationData` table, KMS key, public Lambda Web Function, SSM secret access, internal endpoint invoke grants, alarms, and stack outputs.
- [x] Configure environment for table name, KMS key, Google client ID, client secret SSM parameter name, redirect URI, web return URL, User Service URL, Firebase project ID, and CORS origins.
- [x] Add `infra/aws/integrations-service.Dockerfile`, `build:zip:integrations` script, and `infra/aws/.env.example` settings.
- [x] Add the stack to `bin/second-memory.ts` and the GitHub Actions deployment workflow in dependency order.
- [x] Update `infra/aws/README.md` and `docs/architecture/aws-architecture.md`.
- [ ] Verify with CDK synthesis and diff, ZIP build, and an unsigned request check returning 403 on the internal endpoint or browser preflight check on the public endpoint.

### 004-5 Add integrations client SDK

- [x] Add `IntegrationsApiClient` in `packages/client-sdk` with `listConnections`, `startConnection`, and `deleteConnection`.
- [x] Reuse the existing Firebase token getter pattern used by `AskApiClient`.
- [x] Verify with client-sdk tests and `pnpm build:packages`.

### 004-6 Add Integrations screen for Gmail linking

- [ ] Add an **Integrations** screen in `AuthenticatedView` next to **Settings**, using an `AuthenticatedScreen` value such as `integrations`. Keep the main memory tabs focused on Self-talk, Ask, Search, and Recent.
- [ ] Add `getIntegrationsApiBaseUrl()` and `NEXT_PUBLIC_INTEGRATIONS_API_URL` usage in `apps/web`.
- [ ] Add the Gmail connections section to the new Integrations screen, listing linked Gmail accounts with status badges, **Connect Gmail**, **Reconnect**, and **Disconnect**.
- [ ] Start the OAuth flow by calling `startConnection` and navigating to `authorizationUrl`.
- [ ] Read callback result query parameters on load, open the Integrations screen, show result or error messages, and clear the params from the URL.
- [ ] Keep loading and error states. Hide sync controls until Step 2.
- [ ] Update `apps/web/README.md` and `.env.example` if present.
- [ ] Verify with component or hook tests where practical and a local manual link, reconnect, and disconnect run against a Google test account.

### 004-7 Add email entry type and integration memory credit kind

- [x] Extend `EntryType` in `packages/shared-types` with `email` and update `CreateInternalMemoryRequest`, list, and search query types.
- [x] Update Memory Service DTO validators and filters to accept `email`. Keep public create limited to `note` and `self_talk`.
- [x] Add `integration_memory` to `CREDIT_ACTION_KINDS`. Confirm User Service maps it to the Ask balance and accepts it in charge validation.
- [x] Update client and UI entry type labels or displays that list entry types.
- [x] Verify with Memory Service validator and internal create tests, User Service credit tests, shared package builds, and web/mobile builds.

### 004-8 Add Google token refresh and Gmail reading

- [x] Add `GoogleTokenService` to decrypt the refresh token, refresh the access token, persist a rotated refresh token, and map `invalid_grant` to connection status `needs_reauth`.
- [x] Add `gmail.client.ts` for label lookup, labelled message listing, and message fetch.
- [x] Add email text extraction preferring `text/plain`, falling back to stripped `text/html`, ignoring attachments, and capping input length.
- [x] Return a typed label-missing outcome when `second-memory` does not exist.
- [x] Verify with unit tests for token refresh outcomes, label lookup, HTML fallback, empty content, large bodies, and attachments.

### 004-9 Add integration LLM summarization

- [x] Add integration service config for its own OpenAI-compatible base URL, model, timeout, and SSM API key parameter.
- [x] Add a thin OpenAI-compatible client module and error mapping.
- [x] Add the email-to-memory prompt that preserves useful facts and treats email content as untrusted data.
- [x] Reject empty LLM output as a failed summarization.
- [x] Verify with unit tests for request shape, timeout and error mapping, prompt-injection wording, output trimming, and empty output handling.

### 004-10 Implement manual Gmail sync pipeline

- [x] Add per-message and sync-lease records and DynamoDB operations.
- [x] Add the source-agnostic capture pipeline: stable charge ID, Ask credit charge, LLM summary, save generated content, internal Memory capture with `entryType: "email"`, source URL, occurred date, and idempotency key.
- [x] Implement refund and retry rules for LLM failure, Memory rejection, and ambiguous Memory responses.
- [x] Add `POST /v1/integrations/gmail/sync` with ownership check, lease handling, token refresh, label check, bounded batch, skip-done, insufficient-credit stop, and response mapping.
- [x] Add IAM grants in the integrations stack for internal User Service credit calls and internal Memory capture.
- [x] Update `services/integrations-service/README.md` with sync route and local testing steps.
- [x] Verify with unit tests for batch limits, labels, credit exhaustion, refunds, retries without extra charge, lease conflicts, reconnect state, and isolated users.

### 004-11 Add sync UI and captured memory display

- [x] Extend `IntegrationsApiClient` with `syncGmailConnection`.
- [x] Add **Sync now** to active Gmail connections on the Integrations screen with busy state, disabled state during sync, and result refresh.
- [x] Show sync outcome messages on the Integrations screen for completed, label missing, insufficient credits with reset time, and reconnect required.
- [x] Show newly captured memories on the Integrations screen after sync, including subject or sender, date, and excerpt. Support opening the Gmail source link where the UI supports links.
- [x] Ensure Recent, Search, and Ask show `email` entry types cleanly and refreshed credit balances after sync.
- [x] Update `apps/web/README.md`.
- [ ] Verify with tests for sync result rendering and manual end-to-end checks.

### 004-12 Complete end-to-end verification and documentation

- [ ] Run `pnpm check`, `pnpm build`, and `pnpm format:check`.
- [ ] Run the manual end-to-end checklist against a Google test account: link, same-user link reuse, shared Gmail across two users, missing label, labelled sync, duplicate sync, label removal, zero credits, revoked grant reconnect, and disconnect.
- [ ] Confirm logs contain no tokens, secrets, email bodies, or subjects.
- [ ] Confirm alarms exist for the new endpoint and update deployment verification notes in `infra/aws/README.md`.
- [ ] Confirm READMEs for the new service, Memory Service, User Service, and web app reflect the shipped behavior.

### 004-13 Move header actions under a More menu

- [x] Do this after tasks `004-1` through `004-12` are complete.
- [x] Add a **More** menu button to the main signed-in header in `AuthenticatedView`. Keep the user display name visible and move **Integrations**, **Settings**, and **Sign out** into the menu so the main screen stays neat.
- [x] Support keyboard and pointer use. Close the menu on selection, outside click, and Escape. Give the button and menu clear accessible names and expanded state.
- [x] Keep the Integrations screen and its callback return flow working after the move. Sign out remains one action inside the menu.
- [x] Update `apps/web/README.md` with the new header navigation.
- [ ] Verify with component tests for opening and closing the menu, selecting each action, and calling sign out, plus a manual check on desktop and narrow layouts.
