# User Service DynamoDB cutover plan

- Move identity storage from PostgreSQL to the `UserData` DynamoDB table.
- Resume existing and first-time sign-ins after the deployment pause.
- Preserve Firebase UIDs, user IDs, and tenant IDs for access to memories and Ask sessions.
- Follow this sequence for stage 4 of the [User Service rollout](user-service-rollout-plan.md).

## Table and runtime configuration

- Create the `UserData` CDK construct with on-demand capacity, point-in-time recovery, and retention.
- Export the generated table name as `UserDataTableName`. Pass it to User Service as `USER_DATA_TABLE_NAME`.

| Item            | Partition key (`pk`)     | Sort key (`sk`) | Attributes                                |
| --------------- | ------------------------ | --------------- | ----------------------------------------- |
| User profile    | `USER#<userId>`          | `PROFILE`       | `tenantId`, optional `email`, `createdAt` |
| Firebase lookup | `FIREBASE#<firebaseUid>` | `IDENTITY`      | `userId`                                  |
| Tenant          | `TENANT#<tenantId>`      | `PROFILE`       | Optional `name`, `createdAt`              |

- Keep the `POST /internal/v1/auth/resolve` contract.
- Grant User Service `GetItem` and transaction-scoped `PutItem` and `ConditionCheckItem` on `UserData`.
- Use strongly consistent reads for Firebase lookups and user profiles.
- Create the lookup, profile, and tenant in one conditional transaction. Concurrent requests return the IDs from the successful write.

## Cutover steps

### 1. Prepare the code

- Add `UserData` and the DynamoDB adapter. Remove the `Identities` construct and its stack output.
- Support `dry-run`, `apply`, and `verify` in the backfill command.
- Prepare a Memory Prisma migration to drop `entries_tenant_id_fkey`, `entries_user_id_fkey`, and `tags_tenant_id_fkey`. Keep the owner UUID columns and indexes.
- Always look up the account in DynamoDB first. On a miss, check PostgreSQL and copy any matching account with its exact IDs. If both stores have no match, create the account in DynamoDB.

### 2. Backfill, switch, and verify

- Record the physical name of `Identities` from the `IdentityTableName` output and verify the table is empty before deployment removes that output.
- Apply the preparatory Memory migration.
- Pause invocations of the IAM-protected User Service endpoint before the deployment. Temporarily deny `lambda:InvokeWebFunctionEndpoint` on the endpoint ARN. Confirm callers can no longer enter the old revision, then wait for in-flight PostgreSQL account writes to finish. Keep the pause in place during the deploy. [Lambda Web Function access control](https://docs.aws.amazon.com/lambda/latest/dg/web-functions-endpoint-access-control.html)
- Deploy through `main`. Confirm `UserData` is active and the endpoint routes to the new revision before restoring invocation access. [Lambda Web Function endpoints](https://docs.aws.amazon.com/lambda/latest/dg/web-functions-endpoints.html)
- After `UserData` is active, delete the old table by its recorded name and verify the deletion. CloudFormation keeps the physical table under its retention policy. [CloudFormation deletion policy](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html)
- Run `dry-run` and `apply`. Preserve exact IDs, nullable metadata, and timestamp precision. Accept identical items on retry and stop on conflicts. Report counts without personal data.
- Run `verify` to check PostgreSQL mappings, Memory entry owner pairs, and tag tenant references in `UserData`.
- Confirm that a known account keeps its IDs and can resume an Ask session within its TTL.
- Confirm that a new account can capture, list, and recall a tagged memory.
- The switch is one-way. Resolve verification failures before retiring PostgreSQL identity storage.

### 3. Remove PostgreSQL identity storage

- After verification passes, deploy DynamoDB-only User Service code. Remove the PostgreSQL fallback.
- Wait for older revisions to drain. Then remove User Service's PostgreSQL credential grants.
- Apply a separate Memory Prisma migration to drop `users` and `tenants`.

## Pre-production checks

- Rehearse the migration on disposable databases, including dry runs, identical retries, and conflicting mappings.
- Test the fallback with a legacy account absent from DynamoDB. Check that concurrent first-time sign-ins create one account in DynamoDB.
- Check that each Firebase UID keeps one `userId` and `tenantId` and resolves immediately after the switch.
- Verify tagged capture, listing, recall, and account isolation for a user absent from PostgreSQL's identity tables.
- Build the User Service Arm64 ZIP and verify the CDK diff adds `UserData`, removes `Identities`, and preserves the User Service endpoint.
