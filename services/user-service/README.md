# User Service

Resolves Firebase ID tokens to user and tenant IDs. User Service looks up accounts in DynamoDB and creates an account in a single transaction on a miss.

`POST /internal/v1/auth/resolve` accepts `{ "idToken": "<Firebase ID token>" }` and returns HTTP 200 with `userId` and `tenantId`. Invalid bodies return 400, invalid tokens return 401, and dependency failures return 503.

The AWS endpoint uses IAM authentication. Local development assumes a trusted local caller.

Build the Arm64 ZIP with `pnpm --filter @second-memory/aws build:zip:user`.

For local development, configure `.env` from `.env.example` and start DynamoDB Local. Create the identity table once using dummy AWS credentials in the shell. [DynamoDB Local setup](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html)

```sh
aws dynamodb create-table --endpoint-url http://localhost:8000 --region us-east-1 --table-name local-user-data --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE --billing-mode PAY_PER_REQUEST
pnpm --filter @second-memory/user-service dev
```

Local requests use loopback port 3003.

## Tests

Set `USER_TEST_DYNAMODB_ENDPOINT` to a disposable DynamoDB Local endpoint and run `pnpm --filter @second-memory/user-service test:e2e` from the repository root. The suite creates and removes its own table.

## AWS deployment

The stack outputs `UserDataTableName`, `UserServiceUrl`, `UserServiceEndpointArn`, and `UserServiceRevision`. See the [cutover plan](../../docs/architecture/user-service-dynamodb-cutover-plan.md#3-remove-postgresql-identity-storage) for the PostgreSQL retirement sequence.

Verify with an operator principal granted `lambda:InvokeWebFunctionEndpoint` on the exact endpoint ARN. Sign requests for service `lambda` in the deployed Region, including `X-Amz-Content-SHA256`. Resolve an existing test account and compare the IDs with those recorded before deployment. Verify unsigned access returns 403 and a signed request with an invalid Firebase token returns 401. Keep tokens and credentials out of logs and shell history.

Pushes to `main` trigger AWS deployment through the existing workflow. Local synthesis and ZIP builds support verification before a rollout is authorized.
