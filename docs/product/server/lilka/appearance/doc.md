# appearance

## Purpose
Manages visual appearance of the Lilka workspace — color themes, file icon themes, product icon themes, and workspace layout preferences. Provides a marketplace catalog for discovering and installing appearance extensions from multiple sources.

## Responsibilities
- Theme management: create, update, delete, apply, and reset color themes
- Icon theme management: create, update, delete, apply, and reset file icon themes
- Marketplace catalog: browse available appearance extensions from multiple sources (local-catalog, open-vsx, lilka-marketplace, vsix)
- Extension installation: install marketplace extensions through the catalog port, extracting VSIX packages and registering themes
- Built-in registry: maintain a registry of installed extensions and their contributed themes
- Settings management: persist workspace appearance preferences (active theme, active icon theme, layout options)
- Artifact import/export: export themes as portable artifacts and import them from marketplace or local VSIX files
- Icon resolution: resolve file/folder icons based on the effective icon theme for a given space

## Domain Rules
- Marketplace catalog is separate from the installed registry — catalog lists what is available, registry tracks what is installed
- Extensions do not execute code — they contribute static theme definitions and icon mappings only
- Installation always goes through the catalog port (`AppearanceMarketplaceCatalogContract`) to find candidates before delegating to the package installer
- Incompatible extensions (e.g. product icon themes not yet supported) are visible in the catalog but not installable
- Extension sources are abstracted behind the `AppearanceMarketplaceCatalogContract` — adapters can be added without changing domain logic
- Active appearance is optional; the client provides defaults when no theme is applied
- Theme and icon theme artifacts must validate against shared marketplace artifact schemas
- Import is atomic — failure leaves state unchanged

## User Stories
- As a user, I want to browse the marketplace catalog to discover available color themes, icon themes, and product icon themes
- As a user, I want to install an extension from the local catalog so its themes become available in my workspace
- As a user, I want to import a VSIX file from disk to install a third-party appearance extension
- As a user, I want to filter marketplace extensions by category (color-theme, icon-theme, product-icon-theme) and compatibility status
