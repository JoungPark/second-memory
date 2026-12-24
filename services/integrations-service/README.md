# Integrations Service

NestJS service for external integrations. It owns provider connections, OAuth flows, encrypted refresh tokens, sync state, and provider-specific logic.

The service currently provides Google connection linking and management routes plus `GET /health`. Gmail sync routes are added by the following tasks in [004](../../docs/tasks/004-gmail-integration.md).

## API

- `POST /v1/connections/google/start` — Firebase bearer. Starts Google OAuth linking or reconnecting (`connectionId` optional). Returns `{ authorizationUrl }`.
- `GET /v1/connections/google/callback` - Public OAuth callback. Validates single-use state, exchanges the code, and redirects to the configured web app's `/integrations` route with a `result` query parameter.
- `GET /v1/connections` — Firebase bearer. Lists the caller's connections without token fields.
- `DELETE /v1/connections/:connectionId` — Firebase bearer. Revokes Google access and removes the connection.
- `GET /health` — Service health.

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

| Variable                                    | Purpose                                                               |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `PORT`                                      | Local HTTP port. Default `3004`.                                      |
| `USER_SERVICE_URL`                          | Trusted User Service endpoint for identity resolution and credits.    |
| `MEMORY_SERVICE_URL`                        | Trusted Memory Service endpoint for internal memory capture.          |
| `CORS_ORIGINS`                              | Comma-separated browser origins allowed to call the service.          |
| `INTEGRATION_DATA_TABLE_NAME`               | DynamoDB table for connections, OAuth state, and sync state.          |
| `GOOGLE_TOKEN_KMS_KEY_ARN`                  | KMS key used to encrypt stored refresh tokens.                        |
| `AWS_REGION`                                | AWS Region for DynamoDB, KMS, and SSM.                                |
| `GOOGLE_OAUTH_CLIENT_ID`                    | Google OAuth Web application client ID.                               |
| `GOOGLE_OAUTH_CLIENT_SECRET`                | Google OAuth client secret for local development.                     |
| `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME` | SSM `SecureString` parameter holding the client secret on Lambda Web. |
| `GOOGLE_OAUTH_REDIRECT_URI`                 | Registered Google OAuth callback URL.                                 |
| `WEB_CONNECTIONS_RETURN_URL`                | Web app URL the OAuth callback redirects to after linking an account. |

On Lambda Web, the service reads the Google client secret from SSM Parameter Store at startup. Local runs use `GOOGLE_OAUTH_CLIENT_SECRET` from `.env`.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Enable the **Gmail API**.
3. Configure the OAuth consent screen. Use **Testing** publishing status during development and add the test Google accounts under **Test users**. Refresh tokens issued in Testing mode expire after 7 days.
4. Create an OAuth client of type **Web application**.
5. Add the exact callback URL to **Authorized redirect URIs**. For local development this is `http://localhost:3004/v1/connections/google/callback`. Use the deployed HTTPS callback URL in production.
6. Use the scopes `openid`, `email`, and `https://www.googleapis.com/auth/gmail.readonly`. The service requests offline access so Google returns a refresh token.
7. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` locally. On AWS, store the secret in an SSM `SecureString` parameter and set `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME`.

`gmail.readonly` is a restricted Google scope. Serving external users requires Google verification and may require a security assessment. Keep the OAuth app in Testing mode until that is ready.

## Tests

```bash
pnpm --filter @second-memory/integrations-service test
pnpm --filter @second-memory/integrations-service lint
pnpm --filter @second-memory/integrations-service build
```
