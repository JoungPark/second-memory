# AWS deployment and operations

One CDK app deploys six stacks. `SecondMemoryMemoryService` runs the external Memory API and the IAM-protected internal API as separate Lambda Web Functions. `SecondMemoryUserService` exposes a Firebase-authenticated balance read and IAM-protected identity, charge, and refund routes. `SecondMemoryAskService` runs external Ask, stores sessions in an on-demand DynamoDB table, and calls internal Memory for search and summary writes. `SecondMemoryIntegrationsService` runs Google connection linking and owns encrypted OAuth connections and integration state in its own DynamoDB table. `SecondMemoryOAuthService` runs the external and IAM-protected internal OAuth Service functions and owns its own authorization table. `SecondMemoryMcpService` runs the external MCP endpoint and calls internal OAuth and Memory. Each endpoint has CloudWatch alarms for HTTP 5xx responses and throttling. [AWS architecture](../../docs/architecture/aws-architecture.md)

The User Service stack outputs `UserServiceUrl` for `GET /v1/credits` and `InternalUserServiceUrl` with `InternalUserServiceEndpointArn` for signed backend calls. Set `NOTE_DAILY_CREDIT_LIMIT` and `ASK_DAILY_CREDIT_LIMIT` to configure the User Service functions. The default settings are 100 and 10. [User Service setup](../../services/user-service/README.md)

## Workspace setup

Use Node.js, the pnpm version pinned in the root `package.json`, Docker Buildx with Linux Arm64 support, and an AWS CLI profile for the target account. Use the same profile for CDK and choose a Region that supports Lambda Web Functions. [Supported Regions](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html)

Copy `infra/aws/.env.example` to `infra/aws/.env` for a new workspace. Set the AWS account, Region, and exact HTTPS origins for browser clients. Set `ALARM_TOPIC_ARN` to an existing SNS topic if you want alarm notifications. [Example configuration](.env.example)

CDK synthesizes all stacks even when you select one. Configure all six services and make their ZIPs available before running a diff or deploy. For subsequent updates, rebuild the ZIPs affected by your changes.

Both providers require an HTTPS base URL without credentials, a query, or a fragment, and a nonempty model name. Before starting the functions, create five separate, nonempty SSM Parameter Store `SecureString` values in the target account and Region. The settings in `infra/aws/.env` identify existing parameters.

| CDK setting                                 | Parameter value                | Read at startup by    |
| ------------------------------------------- | ------------------------------ | --------------------- |
| `DATABASE_URL_PARAMETER_NAME`               | PostgreSQL connection URL      | Both Memory functions |
| `EMBEDDING_API_KEY_PARAMETER_NAME`          | Embedding provider API key     | Both Memory functions |
| `ASK_OPENAI_API_KEY_PARAMETER_NAME`         | Chat provider API key          | Ask                   |
| `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME` | Google OAuth Web client secret | Integrations          |
| `INTEGRATION_LLM_API_KEY_PARAMETER_NAME`    | Integration LLM API key        | Integrations          |

Run the commands in this README from the repository root. Install dependencies and confirm the active AWS identity.

```powershell
aws sts get-caller-identity
pnpm install --frozen-lockfile
```

If the account and Region need CDK bootstrapping, run these commands with the values from `infra/aws/.env`.

```powershell
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk bootstrap "aws://<account-id>/<region>"
```

## Deployment from GitHub

GitHub Actions deploys the AWS backends on pushes to `main` and supports manual runs from `main`. [GitHub Actions deployment guide](github-actions-deployment.md)

## Deploy all services

If PostgreSQL uses a private CA, place the certificate at `infra/aws/database-ca.pem` before building Memory. From the repository root, build the Linux Arm64 ZIPs into `infra/aws/dist/assets` and compile the CDK app. Recompile the CDK app after stack changes because the CLI runs `dist/bin/second-memory.js`.

```powershell
pnpm --filter @second-memory/aws build:zips
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff --method=template
pnpm --filter @second-memory/aws cdk deploy --all
```

The diff compares the synthesized and deployed templates for all stacks. Use `--all` on deploy to select all stacks. CDK deploys User Service first, then the dependent services in dependency order. Each dependent stack uses the endpoint URL and ARN exports published by its upstream stacks.

## Memory service

Set `EMBEDDING_BASE_URL` and `EMBEDDING_MODEL`. Use the model that produced the existing vectors. Set `FIREBASE_PROJECT_ID` for User Service. CDK configures both external and internal Memory to sign requests to User Service. Internal Memory uses credit access for its MCP routes. Memory requires PostgreSQL with the Prisma migrations applied and pgvector enabled. The database must accept verified TLS connections from Lambda's public IPv4 egress.

If the Memory parameters use a customer-managed KMS key, set `SSM_PARAMETER_KMS_KEY_ARN` to its ARN.

If PostgreSQL uses a private CA, save the certificate as `infra/aws/database-ca.pem` before building. For Aiven, download the **CA Certificate** from **Connection information** on the PostgreSQL service’s **Overview** page. For RDS, use the root CA that matches the instance's configured CA. The Docker build validates and packages the certificate for Prisma TLS verification. [CA copy script](copy-database-ca.mjs)

### Deploy Memory

Both Memory functions use `infra/aws/dist/assets/memory-service.zip` by default. To update one independently, point the other at the ZIP for its serving revision using `MEMORY_ARTIFACT_PATH` for external Memory or `INTERNAL_MEMORY_ARTIFACT_PATH` for internal Memory. Archive the serving ZIP before rebuilding if it is at the default output path.

Build the ZIP and review the stack diff before deploying. The build checks that the extracted ZIP loads the Linux Arm64 Prisma engine and startup modules with `require(esm)` disabled.

```powershell
pnpm --filter @second-memory/aws build:zip:memory
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff SecondMemoryMemoryService --method=template
pnpm --filter @second-memory/aws cdk deploy SecondMemoryMemoryService
```

CDK includes User Service when deploying Memory. Once User Service has published its endpoint exports, add `--exclusively` to deploy just the Memory stack.

Record `MemoryServiceUrl`, `MemoryServiceRevision`, `InternalMemoryServiceUrl`, `InternalMemoryServiceEndpointArn`, and `InternalMemoryServiceRevision` from the stack outputs.

### Verify external Memory

Send `GET /health` to `MemoryServiceUrl` and check for HTTP 200 with `status: "ok"` and `database: "ok"`. For a Lambda 502, inspect the `lambda-web-error-type` response header and the serving revision's CloudWatch logs. If the app returns HTTP 503 with `database: "unavailable"`, check PostgreSQL connectivity and certificate trust.

Test capture and listing at `/v1/memories` with a Firebase bearer token from a dedicated test account. [Memory end-to-end test instructions](../../services/memory-service/README.md#e2e-tests)

Before deploying changes to identity resolution, record a test account's user and tenant IDs and a known memory. After deployment, confirm the same IDs through User Service, then verify capture and listing through external Memory and recall through Ask. Repeat listing and recall with a second test account to verify isolation. Monitor external Memory and User Service 5xx rates and latency.

Open `/docs` on `MemoryServiceUrl` for Swagger UI or fetch `/docs-json` for the external OpenAPI document. Use **Authorize** with a Firebase ID token to try the memory routes.

To smoke-test the extracted ZIP locally on Arm64, rebuild the Dockerfile with `--target build --load -t second-memory-memory-smoke`. Run that image with `--workdir /unpacked --entrypoint node` and the command `dist/main.js`. Publish port 3001 and pass a `DATABASE_URL` that points to a migrated disposable database reachable from the container.

### Verify internal Memory

Use two dedicated Firebase test accounts. Capture a uniquely identifiable note through external Memory with the first account and record its ID. For signed requests to `InternalMemoryServiceUrl`, use AWS credentials with `lambda:InvokeWebFunctionEndpoint` on `InternalMemoryServiceEndpointArn`. Send JSON with `Content-Type: application/json` and sign for `lambda` in the stack Region using SigV4 and `X-Amz-Content-SHA256`. [Lambda Web endpoint access control](https://docs.aws.amazon.com/lambda/latest/dg/web-functions-endpoint-access-control.html)

1. Call `POST /internal/v1/auth/resolve` on `InternalUserServiceUrl` with each account's Firebase ID token in the JSON field `idToken`. Use a principal with invoke permission on `InternalUserServiceEndpointArn`. Verify HTTP 200 with distinct user IDs and record each account's `tenantId` and `userId`.
2. Call `POST /internal/v1/memories/search` with the note text in `query`. Include each account's IDs in the signed `x-tenant-id` and `x-user-id` headers. Verify that the note ID appears only in the owner's results.
3. Call `POST /internal/v1/memories` twice with the owner's signed headers and the same body. Set `entryType` to `conversation_summary`, put a unique marker in `content`, and reuse the same `idempotencyKey`. Verify that both responses return the same ID. Use each account's Firebase bearer token on external `GET /v1/memories` with the marker as `keyword` to verify that only the owner sees the single synthetic summary.
4. Call `POST /internal/v1/mcp/memories` with the owner's signed headers, a unique marker in `content`, and an `idempotencyKey`. Repeat the call with the same key. Verify both responses return the same ID and the Note credit balance decreases once. Call `POST /internal/v1/mcp/memories/search` with the marker and verify only the owner's memory appears. Verify blank content, blank queries, and out-of-range `topK` values return HTTP 400.
5. Verify unsigned requests to the MCP and existing internal memory routes return HTTP 403 on `InternalMemoryServiceUrl` and HTTP 404 on `MemoryServiceUrl`. Verify the removed resolver returns HTTP 404 on external Memory and on IAM-authenticated internal Memory requests.

## Ask service

Set `ASK_OPENAI_BASE_URL` and `ASK_OPENAI_MODEL` to the chat provider and model. Set `ASK_SSM_PARAMETER_KMS_KEY_ARN` if the chat parameter uses a customer-managed key. Lambda Ask signs calls to User Service and internal Memory. Standalone Ask requires a reachable trusted User Service endpoint and keeps sessions in process memory. Lambda execution environments share sessions in the DynamoDB table set by CDK through `ASK_SESSION_TABLE_NAME`.

### Deploy Ask

Build the ZIP and review the stack diff before deploying. CDK includes Memory and User Service when deploying Ask, so review all stacks. Once both dependencies have published their endpoint exports, add `--exclusively` to deploy only Ask.

```powershell
pnpm --filter @second-memory/aws build:zip:ask
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff --method=template
pnpm --filter @second-memory/aws cdk deploy SecondMemoryAskService
```

Record `AskServiceUrl` and `AskServiceRevision` from the stack outputs.

### Verify Ask

Record a known memory and open an Ask session shortly before deployment. After deployment, use the same account to resume that session within its TTL, verify the earlier turn is available and the known memory is cited, and check that the saved summary appears in the owner's Memory listing. Before ending the session, verify a second account receives HTTP 403 when it tries to resume it. If continuity fails, restore the prior Ask revision and repeat the checks against the same endpoint and session table. [User Service verification](../../services/user-service/README.md)

Send `GET /health` to `AskServiceUrl` and check for HTTP 200 with `status: "ok"`. This checks that the process is running. Confirm CORS preflight from the approved browser origins. With dedicated Firebase test accounts, verify that Ask can recall a memory, follow up from another execution environment, save a summary, close a session, expire an idle session, and prevent a second account from resuming it.

### Troubleshoot an Ask health check returning 502

Check the `lambda-web-error-type` response header and the serving Ask revision's CloudWatch logs. `Application.TimeoutListenError` means the process failed to start listening in time. Ask loads its chat key before opening the HTTP port, so a startup failure can also affect `/health`.

If the log says `Unable to read the chat API key SecureString from SSM Parameter Store`, check the serving revision's `ASK_OPENAI_API_KEY_PARAMETER_NAME`. Verify the exact path exists in the same account and Region, contains a nonempty `SecureString`, and the execution role can read and decrypt it. If the parameter is missing, create it at the configured path and retry `GET /health`. A fresh environment reads it on startup. If the path or KMS key in the stack configuration changes, redeploy Ask.

## Integrations service

Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME`, `GOOGLE_OAUTH_REDIRECT_URI`, `WEB_CONNECTIONS_RETURN_URL`, `INTEGRATION_LLM_BASE_URL`, `INTEGRATION_LLM_MODEL`, and `INTEGRATION_LLM_API_KEY_PARAMETER_NAME`. Set `INTEGRATION_LLM_TIMEOUT_MS` to override the default 25000 ms timeout. Calendar sync defaults to 90 past days, 180 future days, and 25 event changes per manual sync; override them with `CALENDAR_SYNC_PAST_DAYS`, `CALENDAR_SYNC_FUTURE_DAYS`, and `CALENDAR_SYNC_BATCH_LIMIT`. Set `INTEGRATION_SSM_PARAMETER_KMS_KEY_ARN` or `INTEGRATION_LLM_SSM_PARAMETER_KMS_KEY_ARN` if the corresponding SSM parameter uses a customer-managed KMS key.

Create a Google Cloud project and enable the **Gmail API** and **Google Calendar API**. Configure an OAuth consent screen in Testing mode with the Google accounts that will connect while developing. Add the scopes `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, and `https://www.googleapis.com/auth/calendar.events.owned.readonly`; the Calendar scopes are sensitive and Gmail read access is restricted, so external production use requires Google verification. Create a **Web application** OAuth client and register `GOOGLE_OAUTH_REDIRECT_URI` as an authorized redirect URI. Store the client secret in `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME` as an SSM `SecureString`.

`GOOGLE_OAUTH_REDIRECT_URI` must be the deployed callback URL: `<IntegrationsServiceUrl>/v1/connections/google/callback`. If the endpoint URL is not known yet, deploy once with a valid HTTPS placeholder URL, copy `IntegrationsServiceUrl` from the stack outputs, register the real callback in Google Cloud, update `infra/aws/.env`, and redeploy. `WEB_CONNECTIONS_RETURN_URL` is the web app URL where the browser returns after linking.

The stack creates the `IntegrationData` DynamoDB table with point-in-time recovery and a customer-managed KMS key for refresh tokens. The function reads `FIREBASE_PROJECT_ID`, the User Service and internal Memory endpoints, and the table and key settings from CDK.

### Deploy Integrations

Build the ZIP and review the stack diff before deploying. CDK includes User Service and Memory when deploying Integrations. Once both dependencies have published their endpoint exports, add `--exclusively` to deploy only Integrations.

```powershell
pnpm --filter @second-memory/aws build:zip:integrations
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff --method=template
pnpm --filter @second-memory/aws cdk deploy SecondMemoryIntegrationsService
```

Record `IntegrationsServiceUrl`, `IntegrationsServiceRevision`, and `IntegrationDataTableName` from the stack outputs.

The stack ID changed from `SecondMemoryIntegrations` to `SecondMemoryIntegrationsService`. If the old stack exists, the new stack creates a new `IntegrationData` table and cannot reuse the old physical Lambda function name while the old stack exists. Cut over in a migration window:

1. Back up the old `IntegrationData` table.
2. Delete the old `SecondMemoryIntegrations` stack while retaining its table.
3. Deploy `SecondMemoryIntegrationsService`.
4. Restore or migrate the backed-up data into the new table.
5. Update the Google OAuth redirect URI and web configuration to the new `IntegrationsServiceUrl`.
6. Remove the old retained table after the backup retention period.

### Verify Integrations

Send `GET /health` to `IntegrationsServiceUrl` and check for HTTP 200 with `status: "ok"`. Confirm a CORS preflight request from an approved browser origin succeeds and rejects an unapproved origin. Verify `POST /v1/connections/google/start` returns HTTP 401 without a Firebase bearer token and that unsigned requests do not reach the service. Verify the OAuth callback with an unknown state redirects to `WEB_CONNECTIONS_RETURN_URL` with `gmail=invalid_state`.

For the first end-to-end check, use a test Google account in the consent screen test users list. Link Gmail from the web app, confirm the connection appears with status `active`, and confirm no token values appear in responses or logs. Disconnect and confirm access is revoked in the Google account. For Calendar, link Calendar on the same account, confirm Gmail remains active, choose owned calendars, run `Sync now`, and confirm per-calendar results and new memories appear with no credit charge. Confirm logs contain counts and error codes only, not event titles, descriptions, attendees, or tokens.

Deploy Calendar changes in dependency order: shared packages and SDK, Memory Service, Integrations Service with the Calendar sync environment settings, then web. Enable the Google Calendar API and add the Calendar scopes before enabling the web controls. To roll back, hide the Calendar controls in web first; backend routes and stored selection/mapping records are additive and can remain deployed. Existing Gmail behavior stays unchanged when no `integration` is supplied.

### Troubleshoot an Integrations health check returning 502

Check the `lambda-web-error-type` response header and the serving revision's CloudWatch logs. Integrations loads its Google OAuth client secret before opening the HTTP port, so a startup failure can also affect `/health`.

If the log says `Unable to read the configured SecureString credentials from SSM Parameter Store`, check the serving revision's `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME` and `INTEGRATION_LLM_API_KEY_PARAMETER_NAME`. Verify both exact paths exist in the same account and Region, contain nonempty `SecureString` values, and the execution role can read and decrypt them. If a parameter is missing, create it at the configured path and retry `GET /health`. A fresh environment reads them on startup. If a path or KMS key in the stack configuration changes, redeploy Integrations.

## OAuth service

Set `OAUTH_ISSUER_URL`, `MCP_RESOURCE_URL`, and `OAUTH_CONSENT_URL`. The issuer must be an exact HTTPS origin. `MCP_RESOURCE_URL` must be the exact HTTPS URI of the MCP endpoint, ending in `/mcp` with no trailing slash, query, or fragment. The consent URL is the web page that shows the approval screen. Set `MCP_RESOURCE_URL` to the final MCP endpoint and deploy OAuth Service after MCP Service is reachable at that URL.

The stack creates the `OAuthData` DynamoDB table with TTL and point-in-time recovery. The external Web Function can invoke the User Service internal endpoint for identity resolution. The internal Web Function has IAM endpoint authentication and read-only table access.

### Deploy OAuth

If the external endpoint URL is not known yet, deploy once with an HTTPS placeholder in `OAUTH_ISSUER_URL`. Copy `OAuthServiceUrl` from the outputs, update `infra/aws/.env`, and deploy again.

```powershell
pnpm --filter @second-memory/aws build:zip:oauth
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff SecondMemoryOAuthService --method=template
pnpm --filter @second-memory/aws cdk deploy SecondMemoryOAuthService
```

Record `OAuthServiceUrl`, `OAuthServiceRevision`, `InternalOAuthServiceUrl`, `InternalOAuthServiceEndpointArn`, `InternalOAuthServiceRevision`, and `OAuthDataTableName`. MCP Service uses `InternalOAuthServiceUrl` and `InternalOAuthServiceEndpointArn` for signed introspection calls.

### Verify OAuth

Send `GET /health` to `OAuthServiceUrl` and `InternalOAuthServiceUrl`. The external request returns HTTP 200 and the external `/docs` page is available. An unsigned request to `InternalOAuthServiceUrl` returns HTTP 403; the internal function does not serve `/docs`. [OAuth Service setup](../../services/oauth-service/README.md)

## MCP service

`SecondMemoryMcpService` runs one external Web Function at `/mcp` and the protected resource metadata paths. CDK sets `MCP_RESOURCE_URL`, `OAUTH_ISSUER_URL`, `INTERNAL_OAUTH_SERVICE_URL`, and `INTERNAL_MEMORY_SERVICE_URL`. `MCP_RESOURCE_URL` is the same single value passed to OAuth Service. The function can invoke only the internal OAuth Service and Memory Service endpoints for token introspection and memory tools.

Build the ZIP and deploy after Memory and OAuth have published their internal endpoint exports:

```powershell
pnpm --filter @second-memory/aws build:zip:mcp
pnpm --filter @second-memory/aws build
pnpm --filter @second-memory/aws cdk diff SecondMemoryMcpService --method=template
pnpm --filter @second-memory/aws cdk deploy SecondMemoryMcpService
```

Record `McpServiceUrl` and `McpServiceRevision`. The service has no database, secret, or SSM parameter access. If `MCP_RESOURCE_URL` changes, deploy MCP Service first, then deploy OAuth Service with the same value and revoke any grants issued for the old resource. [MCP Service setup](../../services/mcp-service/README.md)

## Roll back a revision or rotate credentials

Archive each verified ZIP and its CDK inputs. To roll back, set the corresponding artifact path in `infra/aws/.env` to the absolute path of the archived ZIP.

| Function        | Artifact path setting           |
| --------------- | ------------------------------- |
| External Memory | `MEMORY_ARTIFACT_PATH`          |
| Internal Memory | `INTERNAL_MEMORY_ARTIFACT_PATH` |
| Ask             | `ASK_ARTIFACT_PATH`             |
| User            | `USER_ARTIFACT_PATH`            |
| Integrations    | `INTEGRATION_ARTIFACT_PATH`     |
| OAuth           | `OAUTH_ARTIFACT_PATH`           |
| MCP             | `MCP_ARTIFACT_PATH`             |

Restore compatible inputs. For a Memory rollback, use a ZIP with the CA that matches the database endpoint and keep the other function pointed at its serving ZIP. For Ask, use a ZIP compatible with the deployed DynamoDB session table. Review the diff for endpoint replacement before deploying, then verify the restored revision serves the same URL and passes its smoke checks.

Running environments keep the credentials they loaded at startup. To rotate a credential, store the new value at a new SSM parameter path and update the corresponding setting in `infra/aws/.env`. Deploy fresh revisions for the functions that use it, then verify connectivity with the appropriate smoke checks.
