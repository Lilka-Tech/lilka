# Appearance

## Dependencies
- TypeORM (persistence for theme, icon theme, extension, and preference entities)
- Shared appearance schemas (`@/server/shared/schemas/appearance-schemas`)
- Shared marketplace artifact schemas

## Dependents
- Lilka client (console settings, workspace preferences)
- marketplace-proxy (artifact import via `AppearanceArtifactImporterContract`)

## Contracts Exposed
- `AppearanceRegistryContract` — lists installed extensions and available themes
- `AppearanceResolverContract` — resolves effective settings, color theme, and icon theme per space
- `AppearanceIconResolverContract` — resolves file/folder icons for a given input
- `AppearanceArtifactImporterContract` — imports marketplace artifacts and local VSIX extensions
- `AppearanceMarketplaceCatalogContract` — lists marketplace extensions and finds install candidates

## Contracts Consumed
- None (all contracts are internal to the module)

## Dependency Diagram

```mermaid
graph TD
  subgraph Inbound
    AppearanceRouter
  end

  subgraph Domain
    AppearanceService
    AppearanceRegistryContract
    AppearanceResolverContract
    AppearanceIconResolverContract
    AppearanceArtifactImporterContract
    AppearanceMarketplaceCatalogContract
  end

  subgraph Outbound
    AppearanceExtensionFilesystemAdapter
    LocalAppearanceMarketplaceCatalogAdapter
    CompositeAppearanceMarketplaceCatalogAdapter
    OpenVsxAppearanceMarketplaceCatalogAdapter
  end

  AppearanceRouter --> AppearanceService
  AppearanceService --> AppearanceRegistryContract
  AppearanceService --> AppearanceResolverContract
  AppearanceService --> AppearanceIconResolverContract
  AppearanceService --> AppearanceArtifactImporterContract
  AppearanceService --> AppearanceMarketplaceCatalogContract

  AppearanceMarketplaceCatalogContract --> CompositeAppearanceMarketplaceCatalogAdapter
  CompositeAppearanceMarketplaceCatalogAdapter --> LocalAppearanceMarketplaceCatalogAdapter
  CompositeAppearanceMarketplaceCatalogAdapter --> OpenVsxAppearanceMarketplaceCatalogAdapter
  AppearanceExtensionFilesystemAdapter -.-> AppearanceExtensionPackageInstallerContract
```
