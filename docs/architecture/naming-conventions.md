# Naming Conventions

This document defines naming rules for NestJS services and AWS CDK infrastructure.

## API boundaries

- **external** means an API reachable by web, mobile, OAuth, or MCP clients. The application enforces authentication and authorization. Unprefixed names mean the external API.
- **internal** means an IAM-only service-to-service API under `/internal/v1/...`. Always use the `Internal` prefix.
- Do not use `public` for the API boundary. Keep standard OAuth "public client" terminology, such as `token_endpoint_auth_method: none`, and terms such as public internet addresses.
- Route paths stay `/v1/...` and `/internal/v1/...`. Renaming code does not change API routes.
- Profiles that select the API boundary use `external`, `internal`, and `local`.
- Service directories and package names stay `<domain>-service` and `@second-memory/<domain>-service`.

## NestJS

| Kind                 | File                                | Class                          | Example                                                |
| -------------------- | ----------------------------------- | ------------------------------ | ------------------------------------------------------ |
| External controller  | `<resource>.controller.ts`          | `<Resource>Controller`         | `MemoriesController`, `CreditsController`              |
| Internal controller  | `internal-<resource>.controller.ts` | `Internal<Resource>Controller` | `InternalMemoriesController`, `InternalAuthController` |
| Business logic       | `<resource>.service.ts`             | `<Resource>Service`            | `MemoriesService`, `CreditsService`                    |
| Outbound HTTP client | `<service>.client.ts`               | `<Service>Client`              | `MemoryClient`, `InternalMemoryClient`                 |
| State adapter        | `<resource>-store.ts`               | `<Resource>Store`              | `CreditsStore`, `DynamoOAuthStore`                     |
| Domain persistence   | `<resource>.repository.ts`          | `<Resource>Repository`         | `MemoriesRepository`, `OAuthRepository`                |
| Role provider        | `<role>.ts`                         | `<Role>` suffix                | `McpAuthGuard`, `SearchMemoriesTool`, `TokenCipher`    |

- External controllers have no prefix. Internal controllers use `Internal`.
- The controller noun matches the route resource. For example, a controller at `v1/oauth/authorizations` is `OAuthAuthorizationConsentController`.
- Protocol and well-known controllers may use `@Controller()` with explicit paths. Name them after the protocol role, such as `OAuthTokenController` or `McpController`.
- Use `Service` for business logic and `Client` for outbound service calls. Do not use `*ClientService` or `*StoreService`.
- Use `Repository` for storage-agnostic domain persistence ports and domain repositories, such as `OAuthRepository`, `SessionRepository`, and `MemoriesRepository`. Use `Store` for concrete state adapters, such as `DynamoOAuthStore`, `DynamoSessionStore`, and `InMemorySessionStore`.
- Keep `Repository` storage-agnostic. Put the backing technology on the concrete `Store` implementation, not on the repository port.
- Omit the storage technology from class, file, and folder names by default. Use `IdentityStore`, `CreditsStore`, `ConnectionsStore`, `CalendarSelectionStore`, `CalendarSyncStore`, and `GmailSyncStore` rather than `Dynamo*` names. Do not create a `dynamodb/` folder unless multiple implementations coexist.
- Keep a technology qualifier only when multiple implementations of the capability coexist or the concrete class needs to differ from its interface, such as `InMemorySessionStore` and `DynamoSessionStore`, or `OAuthRepository` and `DynamoOAuthStore`.
- Do not put `Db` in a store class name. Use `DynamoSessionStore`, not `DynamoDbSessionStore`.
- Name interfaces, abstract classes, and injection tokens for the capability or port, such as `SessionRepository`, `OAuthRepository`, or `OAuthClientResolver`. Name concrete implementations for their backing mechanism or role when a qualifier is needed, such as `InMemorySessionStore`, `DynamoSessionStore`, or `DynamoOAuthStore`.
- Keep `OAuth` and `Mcp` spelling in identifiers. Do not switch between `Mcp` and `MCP` in code names.
- Service-local DTO and method names follow the same boundary. If an external and internal name would collide, use the `External` prefix, such as `ExternalSearchMemoriesDto`.

## AWS CDK

| Item                    | Convention                                                                          | Example                                          |
| ----------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------ |
| Stack file              | `<service>-service-stack.ts`                                                        | `integrations-service-stack.ts`                  |
| Stack class             | `<Service>ServiceStack`                                                             | `IntegrationsServiceStack`                       |
| Stack props             | `<Service>ServiceStackProps`, exported                                              | `IntegrationsServiceStackProps`                  |
| Stack ID                | `SecondMemory<Service>Service`                                                      | `SecondMemoryIntegrationsService`                |
| External function       | `<Service>Service`                                                                  | physical name `second-memory-<service>`          |
| Internal function       | `Internal<Service>Service`                                                          | physical name `second-memory-internal-<service>` |
| Endpoint name           | `external` or `internal`                                                            | `defaultEndpoint: { endpointName: 'external' }`  |
| External outputs        | `<Service>Url`, `<Service>Revision`                                                 | `MemoryServiceUrl`                               |
| Internal outputs        | `Internal<Service>Url`, `Internal<Service>EndpointArn`, `Internal<Service>Revision` | `InternalMemoryServiceUrl`                       |
| Shared construct helper | `lib/constructs/<name>.ts`                                                          | `lib/constructs/endpoint-alarms.ts`              |

- Stack props passed from `bin/second-memory.ts` use camelCase and say `internal` when the value is internal, such as `internalMemoryUrl`, `internalMemoryEndpointArn`, and `internalUserServiceUrl`.
- Stack output names and explicit export names use the same identifier, prefixed by the stack name, such as `${stack.stackName}:InternalMemoryServiceUrl`.
- The base name means the external function. Do not create `Public*` functions or outputs.
- Construct IDs, stack IDs, physical function names, and output/export names are deployment identities. Treat renaming them as a migration, not a cosmetic refactor.

## Configuration and environment

- Use `SCREAMING_SNAKE_CASE` for environment variables.
- Service-specific configuration uses the owning domain prefix, such as `USER_`, `MEMORY_`, `ASK_`, `OAUTH_`, `INTEGRATION_`, or `MCP_`.
- Shared configuration has no service prefix, such as `AWS_ACCOUNT`, `AWS_REGION`, `CORS_ORIGINS`, `FIREBASE_PROJECT_ID`, `DATABASE_URL_PARAMETER_NAME`, and `ALARM_TOPIC_ARN`.
- Names for internal service dependencies use `INTERNAL_` plus the target service prefix, such as `INTERNAL_USER_SERVICE_URL`, `INTERNAL_MEMORY_SERVICE_URL`, and `INTERNAL_OAUTH_SERVICE_URL`. External protocol values keep their domain names, such as `MCP_RESOURCE_URL` and `OAUTH_ISSUER_URL`.
- Provider-specific configuration keeps the provider prefix, such as `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME`.
- DynamoDB table variables use `<DOMAIN>_DATA_TABLE_NAME` for the service's shared state table and `<DOMAIN>_<PURPOSE>_TABLE_NAME` for purpose-specific tables, such as `INTEGRATION_DATA_TABLE_NAME` and `ASK_SESSION_TABLE_NAME`.
