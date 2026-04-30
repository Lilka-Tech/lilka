# Appearance

## Stack
- NestJS module with `nestjs-trpc` router
- TypeORM entities for persisted appearance state
- Zod schemas for inputs, outputs, and marketplace artifacts

## Validation
- Runtime validation via `appearance.dto.ts` and shared schema files
- Client-facing responses formatted through `AppearanceFormatter`
- Extension manifests validated during VSIX import (blocked fields, allowed contributes)

## Persistence
- `AppearanceThemeEntity` — user-created color themes
- `AppearanceIconThemeEntity` — user-created icon themes
- `AppearanceExtensionEntity` — installed appearance extensions with their contributed themes
- `AppearancePreferenceEntity` — workspace preferences (active theme, icon theme, layout)

## Marketplace
- `LocalAppearanceCatalogData` provides the built-in catalog of appearance extensions
- `LocalAppearanceMarketplaceCatalogAdapter` serves the local catalog through the contract
- `OpenVsxAppearanceMarketplaceCatalogAdapter` queries Open VSX for appearance extensions
- `CompositeAppearanceMarketplaceCatalogAdapter` aggregates multiple catalog sources with resilience (Promise.allSettled) and deduplication
- Catalog sources are wired in `appearance.module.ts` via `useFactory`

## Extension Installation
- `AppearanceExtensionFilesystemAdapter` handles VSIX extraction, manifest validation, SVG safety checks, and file copying to the extensions root
- Manifest validation enforces `BLOCKED_MANIFEST_FIELDS` and `ALLOWED_CONTRIBUTES`
- SVG files are scanned with `SVG_UNSAFE_PATTERN` before being written to disk
- File size limits and path traversal protection are enforced during extraction

## Security
- `BLOCKED_MANIFEST_FIELDS` — manifest fields that are stripped during import (e.g. activationEvents, main)
- `ALLOWED_CONTRIBUTES` — only theme-related contributes are accepted (themes, iconThemes, productIconThemes)
- `SVG_UNSAFE_PATTERN` — regex blocking `<script>`, event handlers, `<foreignObject>`, external `href`, `xlink:href`, `<use>` with external refs, CSS `url()` with external refs
- File size limits per extracted file
- Path traversal protection (zip slip prevention)
