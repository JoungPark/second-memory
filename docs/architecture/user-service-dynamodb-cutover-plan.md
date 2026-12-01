# User Service DynamoDB cutover plan

- Move identity storage from PostgreSQL to the `UserData` DynamoDB table.
- Keep existing and first-time sign-ins working throughout the cutover.
- Preserve Firebase UIDs, user IDs, and tenant IDs for access to memories and Ask sessions.
- Follow this sequence for stage 4 of the [User Service rollout](user-service-rollout-plan.md).

## Table and runtime configuration

- Create the `UserData` CDK construct with on-demand capacity, point-in-time recovery, and retention.
- Export the generated table name as `UserDataTableName`. Pass it to User Service as `USER_DATA_TABLE_NAME`.

| Item | Partition key (`pk`) | Sort key (`sk`) | Attributes |
| --- | --- | --- | --- |
| User profile | `USER#<userId>` | `PROFILE` | `tenantId`, optional `email`, `createdAt` |
| Firebase lookup | `FIREBASE#<firebaseUid>` | `IDENTITY` | `userId` |
| Tenant | `TENANT#<tenantId>` | `PROFILE` | Optional `name`, `createdAt` |

- Keep the `POST /internal/v1/auth/resolve` contract.
- Grant User Service `GetItem` and `PutItem` on `UserData`.
- Use strongly consistent reads for Firebase lookups and user profiles.
- Create the lookup, profile, and tenant in one conditional transaction. Concurrent requests return the IDs from the successful write.

## Cutover steps

### 1. Prepare the code

- Add `UserData` and both storage adapters. Remove the `Identities` construct and its stack output.
- Write the backfill command with `dry-run`, `apply`, `verify`, and reverse-copy support.
- Prepare a Memory Prisma migration to drop `entries_tenant_id_fkey`, `entries_user_id_fkey`, and `tags_tenant_id_fkey`. Keep the owner UUID columns and indexes.
- Initialize a temporary shared `identity_store` flag in PostgreSQL to `postgres` in that migration. Read the flag without caching.
- Recheck the flag under a shared row lock in each PostgreSQL account-creation transaction. Switching the flag waits for those transactions to finish. [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS)
- After the switch, check PostgreSQL on a DynamoDB lookup miss. Import any matching identity with its exact IDs before creating a new account.

### 2. Backfill, switch, and verify

- Record the physical name of the empty `Identities` table from the `IdentityTableName` output.
- Apply the preparatory Memory migration. Deploy the prepared code with the flag set to `postgres`.
- After `UserData` is active, delete the old table by its recorded name and verify the deletion. CloudFormation keeps the physical table under its retention policy. [CloudFormation deletion policy](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html)
- Confirm that all identity writes go through the prepared User Service and that older revisions have drained.
- Run `dry-run` and `apply`. Preserve exact IDs, nullable metadata, and timestamp precision. Accept identical items on retry and stop on conflicts. Report counts without personal data.
- Set the flag to `dynamodb` while sign-ins continue.
- Run `apply` and `verify` to include accounts created during the initial copy.
- Verify PostgreSQL mappings, Memory entry owner pairs, and tag tenant references in `UserData`.
- Confirm that a known account keeps its IDs and can resume an Ask session within its TTL.
- Confirm that a new account can capture, list, and recall a tagged memory.

### 3. Remove PostgreSQL identity storage

- After verification passes, deploy DynamoDB-only User Service code. Remove the PostgreSQL adapter and feature-flag logic.
- Wait for older revisions to drain. Then remove User Service's PostgreSQL credential grants.
- Apply a separate Memory Prisma migration to drop `users`, `tenants`, and the temporary flag table.

## Rollback

- If verification fails, keep the PostgreSQL tables and both adapters until the issue is resolved.
- If rolling back after new accounts were created in DynamoDB, stop and drain DynamoDB identity writes.
- Reverse-copy the new accounts to PostgreSQL with their exact IDs.
- Verify mappings and Memory ownership references before switching back.

## Pre-production checks

- Rehearse forward and reverse migration on disposable databases, including dry runs, identical retries, and conflicting mappings.
- Test concurrent first sign-ins across the switch, including an account created after the initial backfill.
- Check that each Firebase UID keeps one `userId` and `tenantId` and resolves immediately after the switch.
- Verify tagged capture, listing, recall, and account isolation for a user absent from PostgreSQL's identity tables.
- Build the User Service Arm64 ZIP and verify the CDK diff adds `UserData`, removes `Identities`, and preserves the User Service endpoint.
