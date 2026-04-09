# Monorepo Restructuring — Design Spec

**Date:** 2026-04-06
**Status:** Approved
**Prerequisite for:** Subsystem 3A (Marketplace Core Backend)

## Context

Lilka is currently a flat monolith — `src/server/` (NestJS) + `src/client/` (React/Vite) in a single root with one `package.json`. The marketplace initiative requires a second NestJS app (`apps/marketplace`) and shared types between apps. This spec restructures the repo into a Bun workspaces monorepo.

## Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Workspace tool | Bun workspaces | Native, zero overhead, already the runtime. No need for Turborepo/Nx. |
| Path alias `@/` | Keep as-is | Internal to lilka app, 175 occurrences across 82 files. Reconfigure in `apps/lilka/tsconfig.json` to point to `src/*`. No code changes needed. |
| Shared package name | `@lilka/shared` | Standard npm scope convention. |
| Shared package build | None (source-only) | Bun resolves `.ts` directly. `main` points to `src/index.ts`. |
| Biome config | Root base + app extends | Root `biome.json` has shared rules. `apps/lilka/biome.json` extends it with app-specific overrides. |
| Lock file | Single `bun.lock` at root | Bun workspaces manages it. |
| `docs/` location | Root | Shared across apps. |

## Target Directory Structure

```
lilka/
├── apps/
│   ├── lilka/                    # Existing local app (moved from root)
│   │   ├── src/
│   │   │   ├── client/           # React + Vite
│   │   │   └── server/           # NestJS
│   │   ├── test/                 # unit, integration, e2e, bunfig.toml
│   │   ├── package.json          # App dependencies + "@lilka/shared": "workspace:*"
│   │   ├── tsconfig.json         # baseUrl: "./", paths: { "@/*": ["src/*"] }
│   │   └── biome.json            # extends: "../../biome.json" + server.ts override
│   └── marketplace/              # Skeleton NestJS app (spec 3A)
│       ├── src/
│       │   ├── main.ts           # Bootstrap on port 3001
│       │   └── app.module.ts     # Empty module
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   └── shared/                   # @lilka/shared
│       ├── src/
│       │   ├── index.ts          # Barrel exports
│       │   └── package-schemas.ts # LilkaPackageSchema + all sub-schemas + inferred types
│       ├── package.json          # name: "@lilka/shared"
│       └── tsconfig.json
├── docs/                         # Shared documentation (stays at root)
├── package.json                  # Root: workspaces config, convenience scripts
├── tsconfig.json                 # Root: project references
├── biome.json                    # Root: base linter/formatter config
└── bun.lock                      # Single lock file
```

## File Movement Plan

### What moves

| Source (root) | Destination | Notes |
|---------------|-------------|-------|
| `src/` | `apps/lilka/src/` | Entire directory, no internal changes |
| `test/` | `apps/lilka/test/` | Entire directory, includes `bunfig.toml` |
| `tsconfig.json` | `apps/lilka/tsconfig.json` | Adjust `baseUrl` |

### What stays at root

| File | Content |
|------|---------|
| `package.json` | `"workspaces": ["apps/*", "packages/*"]`, convenience scripts |
| `tsconfig.json` | Project references to apps and packages |
| `biome.json` | Base config (current rules, without lilka-specific overrides) |
| `bun.lock` | Managed by Bun |
| `docs/` | Shared documentation |

### What does NOT move

- `node_modules/` — reinstalled via `bun install` at root
- `dist/` — rebuilt after restructuring
- `docs/` — already at root

## Config Adjustments

### `apps/lilka/tsconfig.json`

- `baseUrl: "./"` — same as before
- `paths: { "@/*": ["src/*"] }` — same mapping, works because internal structure unchanged
- `include: ["src/**/*.ts", "test/**/*.ts", "src/**/*.tsx", "test/**/*.tsx"]`
- `outDir: "./dist"`

### `apps/lilka/vite.config.ts`

- `root: "src/client"` — unchanged (relative to config file)
- `resolve.alias["@/"]` — adjust `path.resolve` to point to `src/` relative to new location
- `build.outDir` — adjust to `"../../dist"` (relative to `root`, i.e., `apps/lilka/dist`)

### `apps/lilka/package.json`

- Inherits all current dependencies
- Adds `"@lilka/shared": "workspace:*"`
- Scripts adjusted for relative paths (mostly unchanged since they're relative to app root)

### `apps/lilka/biome.json`

```json
{
  "extends": ["../../biome.json"],
  "overrides": [
    {
      "includes": ["src/client/service/server.ts"],
      "linter": { "enabled": false },
      "formatter": { "enabled": false }
    }
  ]
}
```

### Root `package.json`

```json
{
  "name": "lilka-monorepo",
  "private": true,
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "bun run --filter lilka-coworker dev",
    "dev:marketplace": "bun run --filter @lilka/marketplace dev",
    "test": "bun run --filter '*' test",
    "test:lilka": "bun run --filter lilka-coworker test",
    "lint": "biome check .",
    "lint:fix": "biome check --write ."
  }
}
```

### Root `tsconfig.json`

```json
{
  "references": [
    { "path": "apps/lilka" },
    { "path": "apps/marketplace" },
    { "path": "packages/shared" }
  ],
  "files": []
}
```

## Shared Package (`packages/shared`)

### `package.json`

```json
{
  "name": "@lilka/shared",
  "version": "1.0.0",
  "private": true,
  "main": "src/index.ts",
  "types": "src/index.ts",
  "dependencies": {
    "zod": "workspace:*"
  }
}
```

### What goes into shared

Extracted from `apps/lilka/src/server/modules/packages/inbound/dtos/package.dtos.ts`:

- `PackageSkillFileSchema` + `PackageSkillFile` type
- `PackageSkillSchema` + `PackageSkill` type
- `PackageModelRefSchema` + `PackageModelRef` type
- `PackageToolRefSchema` + `PackageToolRef` type
- `PackageAgentSchema` + `PackageAgent` type
- `PackageCommandSchema` + `PackageCommand` type
- `PackageStepSchema` + `PackageStep` type (with `PackageStepType` interface)
- `PackageAgencySchema` + `PackageAgency` type (with `PackageAgencyType` interface)
- `LilkaPackageSchema` + `LilkaPackage` type

### What stays in the lilka app

- `MutationImportPackageInput`, `MutationImportPackageOutput` — app-specific DTOs
- `MutationValidatePackageInput`, `MutationValidatePackageOutput` — app-specific DTOs
- `QueryExportInput`, `QueryExportOutput` — app-specific DTOs

### Import impact

After extraction, `package.dtos.ts` in the lilka app:
```typescript
import { LilkaPackageSchema } from '@lilka/shared';
// Re-export for backward compat within the app
export { LilkaPackageSchema, /* ... */ } from '@lilka/shared';
// App-specific DTOs remain here
export const MutationImportPackageInput = LilkaPackageSchema;
// ...
```

Other files importing from `package.dtos.ts` within the lilka app continue working — no changes needed.

## Marketplace Skeleton (`apps/marketplace`)

### `package.json`

```json
{
  "name": "@lilka/marketplace",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "bun run --watch src/main.ts",
    "start": "bun run src/main.ts",
    "test": "echo 'No tests yet'"
  },
  "dependencies": {
    "@lilka/shared": "workspace:*",
    "@nestjs/common": "workspace:*",
    "@nestjs/core": "workspace:*",
    "@nestjs/platform-fastify": "workspace:*",
    "@nestjs/typeorm": "workspace:*",
    "reflect-metadata": "workspace:*",
    "typeorm": "workspace:*",
    "zod": "workspace:*"
  }
}
```

### `main.ts`

Minimal NestJS bootstrap with Fastify on port 3001. No business modules.

### `app.module.ts`

Empty module. TypeORM config for PostgreSQL via env vars (deferred — not configured until spec 3A implementation).

## `nestjs-trpc generate`

The auto-generated file `src/client/service/server.ts` will be regenerated after the move. The `trpc:generate` script in `apps/lilka/package.json` needs its `--entrypoint` path adjusted:

```
"trpc:generate": "nestjs-trpc generate --entrypoint src/server/app.module.ts --output src/client/service"
```

This remains the same (relative to app root). After running the generator, the file is recreated with correct paths.

## Validation Criteria

1. `bun install` at root — no errors
2. `bun run --filter lilka-coworker start:server:dev` — server starts on port 3000
3. `bun run --filter lilka-coworker start:client:dev` — Vite starts on port 5173
4. `bun run --filter lilka-coworker test` — all 59+ tests pass
5. `bun run --filter lilka-coworker typecheck` — no TypeScript errors
6. `bun run --filter @lilka/marketplace dev` — skeleton starts on port 3001
7. `import { LilkaPackageSchema } from '@lilka/shared'` works in both apps
8. `biome check .` — no lint regressions

## Out of Scope

- Marketplace business logic (spec 3A)
- PostgreSQL setup for marketplace (spec 3A)
- CI/CD pipeline changes
- Docker configuration
- Turborepo/Nx adoption (YAGNI)
