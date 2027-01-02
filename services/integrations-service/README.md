# Integrations Service

NestJS service for external integrations. It owns provider connections, OAuth flows, encrypted refresh tokens, sync state, and provider-specific logic.

The service provides Google connection linking and management routes, manual Gmail sync, Calendar picker, selection, and manual sync routes, and `GET /health`.

## API

- `POST /v1/connections/google/start` — Firebase bearer. Starts Google OAuth linking or reconnecting. Accepts optional `connectionId` and `integration` (`gmail` or `calendar`, default `gmail`). Returns `{ authorizationUrl }`. A link requests the capability's scopes; a reconnect requests every scope already stored on the connection.
- `GET /v1/connections/google/callback` - External OAuth callback. Validates single-use state, exchanges the code, and redirects to the configured web app's `/integrations` route with `result` and `integration` query parameters. Adding an integration to an existing Google connection requires the grant to include both the new and existing scopes; a missing scope leaves the connection unchanged.
- `GET /v1/connections` — Firebase bearer. Lists the caller's connections without token fields.
- `DELETE /v1/connections/:connectionId` — Firebase bearer. Revokes Google access and removes the whole connection and its calendar selection. Returns `409 SYNC_IN_PROGRESS` while a Gmail or Calendar sync holds the account's sync lease.
- `DELETE /v1/connections/:connectionId/integrations/:integration` — Firebase bearer (`integration` is `gmail` or `calendar`). Removes only that integration's scopes and returns 200 with `{ connection }` (the remaining connection summary) or `{ connection: null }` when it was the last integration. Removing Calendar clears that account's calendar selection while keeping event mappings; removing Gmail keeps processed-message records. Removing the last integration revokes Google access and deletes the connection. Removing an integration the connection does not currently grant is an idempotent no-op. Returns `409 SYNC_IN_PROGRESS` while a Gmail or Calendar sync holds the account's sync lease.
- `POST /v1/integrations/gmail/sync` — Firebase bearer. Manually syncs labelled `second-memory` mail for an owned connection (`{ connectionId }`).
- `GET /v1/integrations/calendar/calendars?connectionId=<uuid>` — Firebase bearer. Lists calendars with owner access, including hidden owned calendars, with `selected` flags. On first use it selects the primary calendar and records that selection was initialized.
- `PUT /v1/integrations/calendar/selection` — Firebase bearer. Body `{ "connectionId": "uuid", "calendarIds": ["..."] }`. Validates IDs against the live owner-access calendar list, replaces the selection, and returns the updated list. An empty array clears the selection without reseeding the primary later.
- `POST /v1/integrations/calendar/sync` — Firebase bearer. Manually reconciles selected calendars (`{ connectionId }`) into `calendar_event` memories. Returns per-calendar counts, remaining work, and newly captured memories.
- `GET /health` — Service health.

Calendar routes require a connection with both Calendar scopes and active status. Unknown or unowned connections return `404`; a connection without the Calendar scopes returns `409` with `code: INTEGRATION_NOT_CONNECTED`; an inactive connection or invalid Google token returns `409` with `code: NEEDS_REAUTH`; unavailable or shared calendar IDs return `400`; overlapping Calendar syncs return `409` with `code: SYNC_IN_PROGRESS`; Google failures return `503`. Gmail sync follows the same distinction: missing Gmail scope returns `409 INTEGRATION_NOT_CONNECTED` and an inactive or invalid token returns `409 NEEDS_REAUTH`.

## Local development

Run from the repository root. Copy `.env.example` to `.env` and fill in the values you need.

```bash
pnpm install
pnpm build:packages
pnpm --filter @second-memory/integrations-service dev
```

The service listens on port `3004` by default.

```bash
curl http://localhost:3004/health
```

Swagger UI is available at [http://localhost:3004/docs](http://localhost:3004/docs).

## Environment

| Variable                                    | Purpose                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `PORT`                                      | Local HTTP port. Default `3004`.                                        |
| `INTERNAL_USER_SERVICE_URL`                 | Trusted User Service endpoint for identity resolution and credits.      |
| `INTERNAL_MEMORY_SERVICE_URL`               | Trusted Memory Service endpoint for internal memory capture.            |
| `CORS_ORIGINS`                              | Comma-separated browser origins allowed to call the service.            |
| `INTEGRATION_DATA_TABLE_NAME`               | DynamoDB table for connections, OAuth state, and sync state.            |
| `GOOGLE_TOKEN_KMS_KEY_ARN`                  | KMS key used to encrypt stored refresh tokens.                          |
| `AWS_REGION`                                | AWS Region for DynamoDB, KMS, and SSM.                                  |
| `GOOGLE_OAUTH_CLIENT_ID`                    | Google OAuth Web application client ID.                                 |
| `GOOGLE_OAUTH_CLIENT_SECRET`                | Google OAuth client secret for local development.                       |
| `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME` | SSM `SecureString` parameter holding the client secret on Lambda Web.   |
| `GOOGLE_OAUTH_REDIRECT_URI`                 | Registered Google OAuth callback URL.                                   |
| `WEB_CONNECTIONS_RETURN_URL`                | Web app URL the OAuth callback redirects to after linking an account.   |
| `INTEGRATION_LLM_BASE_URL`                  | OpenAI-compatible provider base URL.                                    |
| `INTEGRATION_LLM_MODEL`                     | Model identifier for email memory summarization.                        |
| `INTEGRATION_LLM_TIMEOUT_MS`                | LLM request timeout in milliseconds. Default `25000`.                   |
| `INTEGRATION_LLM_API_KEY`                   | LLM API key for local development.                                      |
| `INTEGRATION_LLM_API_KEY_PARAMETER_NAME`    | SSM `SecureString` parameter holding the LLM API key on Lambda Web.     |
| `GMAIL_SYNC_BATCH_LIMIT`                    | Maximum messages processed per manual sync. Default `5`.                |
| `CALENDAR_SYNC_PAST_DAYS`                   | Days before today included in a Calendar scan. Default `90`.            |
| `CALENDAR_SYNC_FUTURE_DAYS`                 | Days after today included in a Calendar scan. Default `180`.            |
| `CALENDAR_SYNC_BATCH_LIMIT`                 | Maximum Calendar event changes processed per manual sync. Default `25`. |

On Lambda Web, the service reads the Google client secret and integration LLM API key from SSM Parameter Store at startup. Local runs use `GOOGLE_OAUTH_CLIENT_SECRET` and `INTEGRATION_LLM_API_KEY` from `.env`.

## LLM summarization

Email summarization uses its own OpenAI-compatible provider configuration, separate from Ask Service. The client calls `<INTEGRATION_LLM_BASE_URL>/chat/completions` with `INTEGRATION_LLM_MODEL` and a request timeout from `INTEGRATION_LLM_TIMEOUT_MS`. The email prompt treats email content as untrusted data and rejects empty responses.

## Manual Gmail sync

`POST /v1/integrations/gmail/sync` accepts `{ "connectionId": "<uuid>" }` and requires a Firebase bearer token. It processes up to `GMAIL_SYNC_BATCH_LIMIT` labelled emails sequentially:

1. Loads the owned connection and checks status and `gmail.readonly` scope.
2. Acquires a per-connection sync lease. A concurrent sync returns `409 SYNC_IN_PROGRESS`.
3. Refreshes the Google access token. `invalid_grant` marks the connection `needs_reauth` and returns `409 NEEDS_REAUTH`.
4. Finds the `second-memory` label. Missing labels return `{ "status": "label_missing" }` without reading mail.
5. Lists labelled messages and skips records already marked `done`.
6. Charges one `integration_memory` Ask credit, summarizes the email with the configured LLM, and captures it through internal Memory as an `email` entry.

Per-message records store the stable charge ID and generated content. Retries resume without charging or summarizing again. Failed summarization or a confirmed Memory rejection refunds the charge. Insufficient Ask credits stop the sync with `status: "insufficient_credits"`, `askRemaining`, and `resetsAt`. Other upstream failures return `503` while completed messages remain captured. The sync lease is released after every request.

### Local testing

Start User Service, Memory Service, and the integrations service locally with a migrated database, DynamoDB table, and a configured Google OAuth client and LLM key. Link a Gmail test account through the web app or the connection routes. Create a Gmail label named `second-memory` and apply it to a test email. Then call sync with a Firebase ID token:

```bash
curl -X POST http://localhost:3004/v1/integrations/gmail/sync \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"connectionId":"<connection-id>"}'
```

The response reports `scanned`, `captured`, `skipped`, `remaining`, and `stoppedReason`. Running the same request again should skip captured messages without charging or calling the LLM.

## Manual Calendar sync

`POST /v1/integrations/calendar/sync` accepts `{ "connectionId": "<uuid>" }` and requires a Firebase bearer token. It does not use the LLM or charge credits.

1. Loads the owned connection, checks both Calendar scopes, and acquires a per-Google-account sync lease. A concurrent sync returns `409 SYNC_IN_PROGRESS`.
2. Seeds the primary calendar if selection was never initialized, then loads the selected calendars.
3. Scans each selected calendar across the configured window (`CALENDAR_SYNC_PAST_DAYS` and `CALENDAR_SYNC_FUTURE_DAYS`) with expanded recurring events. Cancelled, declined, and non-default events are skipped.
4. Compares fetched events with stored event mappings by stable event key and content hash. New events create `calendar_event` memories, changed events update their memory, unchanged events are skipped, and events no longer present in the window remove their memory. Events that aged out of the window remain as memories.
5. Applies at most `CALENDAR_SYNC_BATCH_LIMIT` creates, updates, and removals across all selected calendars. Each completed item saves its mapping immediately. Repeating the request resumes remaining work.
6. Treats a `404` from Memory as a memory the user deleted: an update marks the mapping `suppressed` so it is never recreated, and a removal clears the mapping. A transient Memory failure stops the batch and leaves remaining work for the next sync.

The response contains one result per selected calendar with `status` (`completed`, `remaining`, or `failed`) and `created`, `updated`, `removed`, `unchanged`, `remaining`, and `captured` fields. One calendar failing does not stop the others. The lease is released after every request.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Enable the **Gmail API** and **Google Calendar API**.
3. Configure the OAuth consent screen. Use **Testing** publishing status during development and add the test Google accounts under **Test users**. Refresh tokens issued in Testing mode expire after 7 days.
4. Create an OAuth client of type **Web application**.
5. Add the exact callback URL to **Authorized redirect URIs**. For local development this is `http://localhost:3004/v1/connections/google/callback`. Use the deployed HTTPS callback URL in production.
6. Add the scopes `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, and `https://www.googleapis.com/auth/calendar.events.owned.readonly`. Google treats the short `email` scope as an alias of `https://www.googleapis.com/auth/userinfo.email`; the service normalizes both forms. Gmail links request the Gmail scope, Calendar links request the Calendar scopes, and reconnects request every scope stored on the connection. The service requests offline access so Google returns a refresh token.
7. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` locally. On AWS, store the secret in an SSM `SecureString` parameter and set `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME`.

`gmail.readonly` is a restricted Google scope. Serving external users requires Google verification and may require a security assessment. Keep the OAuth app in Testing mode until that is ready.

## Tests

```bash
pnpm --filter @second-memory/integrations-service test
pnpm --filter @second-memory/integrations-service lint
pnpm --filter @second-memory/integrations-service build
```
