# Appearance

## Layers
- `domain/dtos` defines Zod inputs and shared artifact types.
- `domain/entities` owns persisted theme, icon theme, and preference records.
- `domain/contracts` defines abstract ports: registry, resolver, icon resolver, marketplace catalog, and package installer.
- `domain/repositories` wraps TypeORM access for appearance state.
- `domain/services` contains built-in registry, color theme resolver, and icon theme resolver.
- `domain/use-cases` contains appearance orchestration (AppearanceService).
- `inbound` exposes the `appearanceRouter` tRPC surface, response formatting, and response DTOs.
- `outbound/adapters` implements domain contracts:
  - `AppearanceExtensionFilesystemAdapter` — installs local VSIX packages to the filesystem.
  - `LocalAppearanceMarketplaceCatalogAdapter` — built-in catalog of appearance extensions (local-catalog, open-vsx placeholders, lilka-marketplace placeholders).
  - `CompositeAppearanceMarketplaceCatalogAdapter` — aggregates multiple catalog sources with resilience and deduplication. Not wired by default; use via `useFactory` when adding real sources.
- `outbound/mappers` maps VS Code extension manifests to Lilka domain types.

## Marketplace Architecture
- The marketplace catalog is accessed exclusively through `AppearanceMarketplaceCatalogContract` (port in domain).
- The default adapter is `LocalAppearanceMarketplaceCatalogAdapter`, providing built-in and placeholder entries.
- To add a real source (Open VSX, Lilka Marketplace), implement a new adapter and wire it through `CompositeAppearanceMarketplaceCatalogAdapter` in the module.
- The marketplace is separate from the installed registry. Installed state is computed by cross-referencing catalog entries with the repository.

## Dependencies
- TypeORM for persistence.
- Shared marketplace and appearance schemas for artifact contracts.

## Dependents
- Lilka client settings and workspace preference contexts.
- Marketplace install/export flows for theme and icon theme artifacts.
