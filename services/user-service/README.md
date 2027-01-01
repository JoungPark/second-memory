# User Service

Resolves Firebase ID tokens to user and tenant IDs. User Service looks up accounts in DynamoDB and creates an account in a single transaction on a miss. It also owns daily Note and Ask credit balances.

`POST /internal/v1/auth/resolve` accepts `{ "idToken": "<Firebase ID token>" }` and returns HTTP 200 with `userId` and `tenantId`. Invalid bodies return 400, invalid tokens return 401, and dependency failures return 503. OAuth Service calls this endpoint to resolve consent and connected-app users.

The external AWS endpoint serves `GET /v1/credits`. Send a Firebase bearer token to read the account's two balances and next reset time. The IAM-only endpoint serves identity resolution, credit charges, and refunds. The [API specs](../../docs/tasks/001-public-demo-usage-limits.md#api-specifications) cover requests and responses.

Build the Arm64 ZIP with `pnpm --filter @second-memory/aws build:zip:user`.

For local development, configure `.env` from `.env.example` and start DynamoDB Local. Create the identity table once using dummy AWS credentials in the shell. [DynamoDB Local setup](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html)

```sh
aws dynamodb create-table --endpoint-url http://localhost:8000 --region us-east-1 --table-name local-user-data --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE --billing-mode PAY_PER_REQUEST
pnpm --filter @second-memory/user-service dev
```

Local requests use loopback port 3003. The local profile exposes both route groups for trusted local callers. Set `CORS_ORIGINS` to the allowed web origins.

Set `NOTE_DAILY_CREDIT_LIMIT` and `ASK_DAILY_CREDIT_LIMIT` to non-negative integers. The defaults are 10 Note credits and 6 Ask credits. New balances start at midnight UTC. Both AWS functions use the same settings and DynamoDB table.

## Tests

Set `USER_TEST_DYNAMODB_ENDPOINT` to a disposable DynamoDB Local endpoint and run `pnpm --filter @second-memory/user-service test:e2e` from the repository root. The suite creates and removes its own table.

## Swagger UI

Swagger UI is available at `/docs` in the local and external profiles. Fetch `/docs-json` for the OpenAPI document. [Local Swagger UI](http://localhost:3003/docs)

- Use **Authorize** with a Firebase ID token to call `/v1/credits`.
- The external profile documents only `/v1/credits`. The local profile also documents the internal routes using `x-tenant-id` and `x-user-id` headers.
- The internal profile does not serve Swagger docs.

## AWS deployment

Use `PublicUserServiceUrl` for the external balance read. Use `InternalUserServiceUrl`, `InternalUserServiceEndpointArn`, and `InternalUserServiceRevision` for signed backend calls. The stack also outputs `UserDataTableName` and `PublicUserServiceRevision`, and keeps the legacy `UserServiceUrl`, `UserServiceEndpointArn`, and `UserServiceRevision` outputs during migration.

Verify with an operator principal granted `lambda:InvokeWebFunctionEndpoint` on the exact endpoint ARN. Sign requests for service `lambda` in the deployed Region, including `X-Amz-Content-SHA256`. Resolve an existing test account and compare the IDs with those recorded before deployment. Verify unsigned access returns 403 and a signed request with an invalid Firebase token returns 401. Keep tokens and credentials out of logs and shell history.

On the external URL, verify a valid Firebase token reads its own balance. Check for HTTP 401 without a token and HTTP 404 on the internal charge and refund routes.

Pushes to `main` trigger AWS deployment through the existing workflow. Local synthesis and ZIP builds support verification before a rollout is authorized.
