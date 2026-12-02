# User Service

Resolves Firebase ID tokens to user and tenant IDs. User Service looks in DynamoDB first. On a miss it copies a matching legacy PostgreSQL account or creates a new account in DynamoDB.

`POST /internal/v1/auth/resolve` accepts `{ "idToken": "<Firebase ID token>" }` and returns HTTP 200 with `userId` and `tenantId`. Invalid bodies return 400, invalid tokens return 401, and dependency failures return 503.

The AWS endpoint uses IAM authentication. Local development assumes a trusted local caller. The Lambda runtime reads `DATABASE_URL_PARAMETER_NAME` from SSM and uses verified PostgreSQL TLS with the packaged database CA.

Build with `pnpm --filter @second-memory/aws build:zip:user`. The build validates the extracted Arm64 Prisma engine and application imports. The temporary adapter uses a local Prisma client for `users` and `tenants`. Apply the preparatory database migration from the Memory Service workspace before deploying the cutover.

For local development, configure `.env` from `.env.example` and start DynamoDB Local. Create the identity table once using dummy AWS credentials in the shell. [DynamoDB Local setup](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html)

```sh
aws dynamodb create-table --endpoint-url http://localhost:8000 --region us-east-1 --table-name local-user-data --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE --billing-mode PAY_PER_REQUEST
pnpm --filter @second-memory/user-service dev
```

Local requests use loopback port 3003.

To test the PostgreSQL adapter, set `MEMORY_E2E_DATABASE_URL` to a migrated disposable database, then run `pnpm --filter @second-memory/user-service test:e2e` from the repository root. Set `USER_TEST_DYNAMODB_ENDPOINT` to a disposable DynamoDB Local endpoint to also rehearse the copy and switch.

Before deploying this revision, record the old table name from `IdentityTableName` and verify that the table is empty. The prepared stack outputs `UserDataTableName`, `UserServiceUrl`, `UserServiceEndpointArn`, and `UserServiceRevision`. See the [cutover plan](../../docs/architecture/user-service-dynamodb-cutover-plan.md) for the switch sequence.

Verify with an operator principal granted `lambda:InvokeWebFunctionEndpoint` on the exact endpoint ARN. Sign requests for service `lambda` in the deployed Region, including `X-Amz-Content-SHA256`. Resolve an existing test account and compare the IDs with those recorded before deployment. Verify unsigned access returns 403 and a signed request with an invalid Firebase token returns 401. Keep tokens and credentials out of logs and shell history.

Pushes to `main` trigger AWS deployment through the existing workflow. Local synthesis and ZIP builds support verification before a rollout is authorized.

## Identity backfill

Build User Service, then set `DATABASE_URL`, `USER_DATA_TABLE_NAME`, and the AWS region and credentials in the operator environment. Use the generated `UserDataTableName` for the table. The operator needs DynamoDB `GetItem` and transaction-scoped `PutItem` and `ConditionCheckItem` on that table. The PostgreSQL connection needs read access to identities and Memory ownership references. For a disposable local rehearsal, use `AWS_ENDPOINT_URL_DYNAMODB` and dummy AWS credentials.

```sh
pnpm --filter @second-memory/user-service identity:backfill dry-run
pnpm --filter @second-memory/user-service identity:backfill apply
pnpm --filter @second-memory/user-service identity:backfill verify
```

`dry-run` and `verify` are read-only. A dry run can report missing records and still succeed. Verification requires those records. `apply` stops on the first conflict and can be rerun from the start after the conflict is resolved. Run the backfill and verification after DynamoDB takes over.
