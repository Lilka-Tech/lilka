# Appearance

## Purpose
Manages Lilka visual appearance assets, marketplace catalog, and workspace display preferences.

## Responsibilities
- Store marketplace-installable themes and icon themes.
- Track the active theme, active icon theme, and local workspace preferences.
- Export and import appearance artifacts using the shared marketplace schemas.
- Provide a marketplace catalog for discovering and installing appearance extensions from multiple sources.
- Maintain a built-in registry of installed extensions separate from the marketplace catalog.

## Domain Rules
- Active appearance is optional; defaults come from the client when no theme is applied.
- Theme and icon theme artifacts must validate against the shared marketplace artifact schemas.
- Workspace preferences are local product settings, not marketplace listings by themselves.
- Marketplace catalog is a first-class feature — it is the entry point for discovering extensions.
- Extensions can come from: local-catalog, open-vsx (placeholder), lilka-marketplace (placeholder), or vsix (local file import).
- Install flow always goes through `AppearanceMarketplaceCatalogContract` to find a candidate before delegating to the package installer.
- Built-in registry (`AppearanceRegistryContract`) is separate from marketplace catalog (`AppearanceMarketplaceCatalogContract`) — one tracks installed state, the other lists available extensions.
- For icon resolution, always use `useFileSystemIconResolver(space)`. Never duplicate resolution logic.
- Marketplace catalog must never contain VSIX parsing logic — that responsibility belongs to `AppearanceExtensionPackageInstallerContract`.
