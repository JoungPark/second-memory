# Tech Debt Notes

Quick-pass review with concrete evidence

- **Inconsistent public/internal endpoint naming** — Memory uses `MemoryServiceUrl`/`InternalMemoryServiceUrl`, User uses `UserServiceUrl` (internal)/`PublicUserServiceUrl`, and OAuth uses `OAuthServiceUrl`/`OAuthInternalUrl`. Standardize on `<Service>Url` for public and `Internal<Service>Url` for internal across CDK, config, and docs.
