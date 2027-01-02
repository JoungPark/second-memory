# 009 — Naming standardization

## Epic

### User Story

As a developer maintaining Second Memory, I want consistent names for API boundaries, NestJS classes, configuration, and CDK resources, so I can find code and infrastructure quickly and add services without guessing conventions.

### Why it matters

The current `public`/`internal` naming is ambiguous because most public endpoints require authentication. Controller, provider, and CDK names also follow different patterns across services. A single convention makes ownership and deployment boundaries clear.

### In scope

- A separate naming convention document.
- Rename the API-boundary concept from `public` to `external`.
- Align controller and provider class and file names.
- Align configuration and environment variable names.
- Rename CDK stacks, functions, outputs, and exports to the convention, including the resulting deployment migration.
- Update tests and service and infrastructure documentation.

### Out of scope

- HTTP route paths and request/response contracts.
- OAuth public-client terminology and public internet terminology.
- Service directory and package names.
- Renaming `MemoriesRepository`.
- Functional behavior changes.

### Acceptance Criteria

- [x] The naming convention document exists and is linked from `docs/README.md`.
- [x] No API-boundary identifier uses `public`; profiles and CDK use `external` and `internal`.
- [x] Controllers follow `<Resource>Controller` and `Internal<Resource>Controller` without `Public` prefixes.
- [x] Providers follow the `Service`, `Client`, `Store`, `Repository`, and role-provider conventions. No `*ClientService` or `*StoreService` names remain. `Dynamo*` provider names are limited to implementations that coexist with another implementation, such as `DynamoSessionStore` and `DynamoOAuthStore`.
- [x] Environment and CDK input variables follow the configuration convention.
- [x] CDK stack IDs, function names, endpoints, outputs, and exports follow the CDK convention.
- [x] `pnpm check`, builds, and `cdk synth` pass. CDK migration and deployment smoke checks pass.
- [x] Service and infrastructure READMEs match the new names, and the resolved naming item is removed from `docs/tech-debt.md`.

## Design document

The rules are defined in [Naming Conventions](../../architecture/naming-conventions.md).

### Architecture and decisions

- **API boundary:** replace `public` with `external` in profiles, controller sets, CDK endpoint names, and documentation. Keep standard OAuth "public client" language and route paths unchanged.
- **NestJS:** rename classes and files only. Keep module boundaries, route decorators, DTO fields, and shared contracts stable unless a name is service-local and unclear. Name state stores after the capability and omit `Dynamo` unless multiple implementations coexist or the class must differ from its interface.
- **CDK TypeScript cleanup:** rename prop names, export stack props interfaces, and move shared helpers to `lib/constructs/`. These changes do not change CloudFormation logical IDs when construct IDs stay the same.
- **CDK deployment migration:** rename stack IDs, construct IDs, physical function names, endpoint names, and outputs/exports to the convention. Use expand, switch, and contract phases so each sub-task ends in a deployable state.
  - User Service changes from internal `UserService` / external `PublicUserService` to external `UserService` and internal `InternalUserService`.
  - Add the new internal User function and new internal exports alongside the old resources first. Switch consumers, then remove old resources and exports.
  - `SecondMemoryIntegrations` becomes `SecondMemoryIntegrationsService`.
  - OAuth internal outputs become `InternalOAuthServiceUrl`, `InternalOAuthServiceEndpointArn`, and `InternalOAuthServiceRevision`.
  - Renaming endpoint names changes external endpoint URLs. Update deployed client configuration as part of each cutover.
  - The new Integrations stack cannot reuse the old physical function name while the old stack exists. Its cutover needs a migration window, a data backup and restore for `IntegrationData`, and updates to the Google redirect URI and web configuration.
  - DynamoDB tables and KMS keys use `RETAIN`. New logical IDs create new resources, so migrate data or accept empty tables before removing old resources.
- **Rollout:** keep old stacks and exports until every consumer uses the new exports. CloudFormation cannot delete or replace an export that another stack is still importing. The old stacks and exports remain the rollback path until each cutover is complete.

## Tasks

### 009-1 Rename the API boundary from public to external

Replace `public` with `external` in `UserServiceProfile`, `OAuthServiceProfile`, profile controller maps, `main.ts` profile checks, CDK profile environment values, and related tests and READMEs. Rename service-local identifiers such as `PublicSearchMemoriesDto` to `ExternalSearchMemoriesDto` and `searchPublicMemories` to `searchExternalMemories` where they describe the external API. Keep OAuth public-client terminology and public internet address checks unchanged.

Verify: `pnpm check` passes for User Service, OAuth Service, and Memory Service. A search for API-boundary `public` names finds only documented exceptions.

### 009-2 Align controller names

Rename `PublicCreditsController` and `public-credits.controller.ts` to `CreditsController` and `credits.controller.ts`. Rename `InternalIdentityController` to `InternalAuthController` to match `internal/v1/auth`. Rename `OAuthConsentController` to `OAuthAuthorizationConsentController` to match `v1/oauth/authorizations`. Update modules, controller lists, specs, and API tests.

Verify: affected service tests pass and route tests confirm unchanged paths and status codes.

### 009-3 Align provider names

Rename the following classes and files, updating imports and specs:

- `DynamoIdentityStore` to `IdentityStore`; move `identity/dynamodb/dynamo-identity-store.ts` to `identity/identity-store.ts`.
- `DynamoCreditsStore` to `CreditsStore` and `dynamo-credits-store.ts` to `credits-store.ts`.
- `DynamoConnectionsStore` to `ConnectionsStore` and `dynamo-connections-store.ts` to `connections-store.ts`.
- `DynamoStateStore` to `OAuthStateStore` and `dynamo-state-store.ts` to `oauth-state-store.ts`.
- `DynamoCalendarSelectionStore` to `CalendarSelectionStore`; keep `calendar-selection-store.ts`.
- `DynamoCalendarSyncStore` to `CalendarSyncStore`; keep `calendar-sync-store.ts`.
- `GmailSyncStore` stays unchanged.
- `DynamoOAuthRepository` to `DynamoOAuthStore`; rename `persistence/dynamo-oauth.repository.ts` to `persistence/dynamo-oauth.store.ts`. Keep the storage-agnostic `OAuthRepository` interface, `OAUTH_REPOSITORY` token, and `persistence/oauth-repository.ts`.
- `MemoryClientService` to `MemoryClient`.
- `SessionStoreService` to `InMemorySessionStore`; rename `session-store.service.ts` to `in-memory-session-store.ts`. Rename the `SessionStore` port to `SessionRepository` in `session-repository.ts`.
- `DynamoDbSessionStore` to `DynamoSessionStore`; rename `dynamodb-session-store.ts` to `dynamo-session-store.ts`.
- `OAuthClientResolverService` to `CimdDcrClientResolver`; keep the existing `OAuthClientResolver` interface.

Verify: `pnpm check` passes for Ask, OAuth, Integrations, and User Services. No `*ClientService`, `*StoreService`, or `DynamoDb*` provider names remain. The only remaining `Dynamo*` provider names are `DynamoSessionStore` and `DynamoOAuthStore`, each paired with another implementation or interface.

### 009-4 Clean up CDK TypeScript names

Export `UserServiceStackProps`. Rename stack props to state `internal` where applicable, such as `internalMemoryUrl` and `internalOAuthServiceUrl`. Move `addEndpointAlarms` from `memory-service-stack.ts` to `lib/constructs/endpoint-alarms.ts` and update all imports. Keep existing construct IDs in this task.

Verify: `pnpm --filter @second-memory/aws build` passes and `cdk synth` produces no unexpected template changes.

### 009-5 Align configuration and environment variable names

Standardize service-specific prefixes. Replace `INTEGRATIONS_*` inputs with `INTEGRATION_*`, align `ASK_OPENAI_*` input and runtime names, and rename Ask's `SESSION_TABLE_NAME` to `ASK_SESSION_TABLE_NAME`. Rename internal dependency URLs consistently across services and CDK: `USER_SERVICE_URL` → `INTERNAL_USER_SERVICE_URL`, `MEMORY_SERVICE_URL` → `INTERNAL_MEMORY_SERVICE_URL`, and `OAUTH_SERVICE_URL` → `INTERNAL_OAUTH_SERVICE_URL`. Keep external protocol values such as `MCP_RESOURCE_URL` and `OAUTH_ISSUER_URL` unchanged. Update service configuration, tests, CDK environment values, `.env.example`, `.github/workflows/deploy-aws.yml`, GitHub repository variables, and docs together.

Verify: `pnpm check` passes. Local and deployed services read the new variables successfully, and no unprefixed `USER_SERVICE_URL`, `MEMORY_SERVICE_URL`, or `OAUTH_SERVICE_URL` runtime references remain.

### 009-6 Add transitional internal CDK resources and exports

Add the new internal User function `InternalUserService` (`second-memory-internal-user-service`) with the same grants and profile as the existing internal function. Keep the existing internal `UserService` and external `PublicUserService` functions running.

Add stack outputs and exports `InternalUserServiceUrl`, `InternalUserServiceEndpointArn`, and `InternalUserServiceRevision` for the new internal User function. Add OAuth internal aliases `InternalOAuthServiceUrl`, `InternalOAuthServiceEndpointArn`, and `InternalOAuthServiceRevision` for the existing internal OAuth function. Keep all old outputs and exports in place.

Update `bin/second-memory.ts` and the caller stacks to use the new internal exports for User and OAuth calls. Update related READMEs and smoke references.

Verify: `cdk diff` shows only additive resources and exports plus caller export switches. Deploy in dependency order (User, OAuth, Memory, Ask, Integrations, MCP). Smoke checks pass through the new internal URLs while old internal resources remain available for rollback.

### 009-7 Retire legacy internal User and OAuth exports

Remove the old internal User function construct `UserService` and its old internal outputs and exports (`UserServiceUrl`, `UserServiceEndpointArn`, `UserServiceRevision`). Remove the old OAuth internal outputs and exports (`OAuthInternalUrl`, `OAuthInternalEndpointArn`, `OAuthInternalRevision`). Confirm no stack imports the removed exports first.

Verify: `cdk diff` removes only the old internal resources, outputs, and exports. Consumers still pass smoke checks through the new internal exports.

### 009-8 Rename external User Service and update its clients

Rename construct `PublicUserService` to `UserService` and physical function name `second-memory-public-user-service` to `second-memory-user-service`. Rename outputs `PublicUserServiceUrl` to `UserServiceUrl` and `PublicUserServiceRevision` to `UserServiceRevision`. Update `bin/second-memory.ts`, READMEs, and smoke references.

Update deployed client configuration for the new external User Service URL before switching traffic.

Verify: `cdk diff` shows the intended external function replacement and output renames. Deploy, update client configuration, and pass smoke checks on `UserServiceUrl` and `GET /v1/credits`.

### 009-9 Rename CDK endpoint names and update external clients

Rename `defaultEndpoint.endpointName` from `public` to `external` in every stack and update alarm calls that use the endpoint name. Internal endpoint names remain `internal`. Update stack output values, READMEs, smoke references, and deployed client configuration for any changed external endpoint URLs.

Verify: `cdk diff` shows only the intended endpoint changes. Deploy, update external client configuration for web, mobile, OAuth, and MCP clients, and pass external smoke checks.

### 009-10 Cut over Integrations stack identity and data

Rename stack `SecondMemoryIntegrations` to `SecondMemoryIntegrationsService` and update `bin/second-memory.ts`, READMEs, and smoke references.

The new stack cannot reuse the old physical function name `second-memory-integrations-service` while the old stack exists. Run this cutover in a migration window: back up `IntegrationData`, delete the old stack while retaining its table, deploy the new stack, restore or migrate integration data, update the Google OAuth redirect URI and web configuration to `IntegrationsServiceUrl`, and remove the old retained table after the backup retention period.

Verify: new stack outputs and external integration flows pass smoke checks with the migrated data. The old stack is removed, external callback configuration points to the new endpoint, and the resolved naming item is removed from `docs/tech-debt.md`.
