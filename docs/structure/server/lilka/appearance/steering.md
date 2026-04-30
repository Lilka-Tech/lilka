# Appearance

## Layers
- `domain/dtos` defines Zod inputs and shared artifact types.
- `domain/entities` owns persisted theme, icon theme, and preference records.
- `domain/repositories` wraps TypeORM access for appearance state.
- `domain/use-cases` contains appearance orchestration.
- `inbound` exposes the `appearanceRouter` tRPC surface and response formatting.
- `outbound` is currently empty because the module has no external adapter.

## Dependencies
- TypeORM for persistence.
- Shared marketplace and appearance schemas for artifact contracts.

## Dependents
- Lilka client settings and workspace preference contexts.
- Marketplace install/export flows for theme and icon theme artifacts.
