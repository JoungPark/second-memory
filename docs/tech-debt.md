# Tech Debt Notes

Quick-pass review with concrete evidence

- **Inconsistent external/internal endpoint naming** — Memory uses `MemoryServiceUrl`/`InternalMemoryServiceUrl` and OAuth uses `OAuthServiceUrl`/`InternalOAuthServiceUrl`. User still uses `PublicUserServiceUrl` for the external endpoint; task [009](tasks/009-naming-standardization.md) renames it to `UserServiceUrl`. See [Naming Conventions](architecture/naming-conventions.md).
