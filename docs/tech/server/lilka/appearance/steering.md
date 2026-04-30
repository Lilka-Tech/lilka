# Appearance

## Stack
- NestJS module with `nestjs-trpc` router.
- TypeORM entities for persisted appearance state.
- Zod schemas for inputs, outputs, and marketplace artifacts.

## Validation
- Runtime validation comes from `appearance.dto.ts` and shared schema files.
- Client-facing responses are formatted through `AppearanceFormatter`.

## Persistence
- `AppearanceThemeEntity`
- `AppearanceIconThemeEntity`
- `AppearancePreferenceEntity`
