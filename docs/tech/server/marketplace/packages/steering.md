# Packages Module

## Stack
- NestJS module wiring TypeORM repositories for the Lilka entities bundled in a package (`AgencyEntity`, `AgentEntity`, `AgentToolPermissionEntity`, `CommandEntity`, `ModelEntity`, `SkillEntity`, `SkillFileEntity`, `SkillGroupEntity`, `StepEntity`, `ToolEntity`)
- `nestjs-trpc` router with Zod-validated inputs/outputs
- Shared `LilkaPackageSchema` (Zod) as the canonical package contract, reused by the `marketplace/listings` module
- Dedicated domain services split by responsibility: export, import, validation

## Environment Variables
- No module-specific environment variables; relies on shared datasource configuration

## External Integrations
- None. All export/import work is local to the Lilka database; the marketplace server shares the same datasource

## Ports Used
- No dedicated ports; served through the app-level tRPC endpoint on port 3001
