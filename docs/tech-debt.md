# Tech Debt Notes

Quick-pass review with concrete evidence

- **Inconsistent external/internal endpoint naming** — Memory uses `MemoryServiceUrl`/`InternalMemoryServiceUrl`, User uses `UserServiceUrl` (internal)/`PublicUserServiceUrl`, and OAuth uses `OAuthServiceUrl`/`OAuthInternalUrl`. Standardize on `<Service>Url` for external and `Internal<Service>Url` for internal across CDK, config, and docs. See [Naming Conventions](architecture/naming-conventions.md) and task [009](tasks/009-naming-standardization.md).
