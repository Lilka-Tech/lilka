# Packages

## Dependencies
- None direct (imports TypeORM for multiple entities)

## Dependents
- All modules that need import/export functionality

## Contracts Exposed
- PackageServiceContract
- PackageExportService
- PackageImportService
- PackageValidatorService

## Contracts Consumed
- None

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Packages --> Agencies
  Packages --> Agents
  Packages --> Skills
  Packages --> Tools
  Packages --> Commands
  Packages --> Steps
```

## Structural Exception: no `domain/entities/`

This module owns no entity — it orchestrates cross-module packaging, consuming entities from agents/skills/agencies via contracts. Packages are serialization artefacts (typed by `LilkaPackage` in `@/server/shared/domain/schemas/package-schemas`), not persisted aggregates, so there is no `@Entity()` declared here. The `PackageRepository` is an orchestration repository that queries entities owned by the `agents`, `agencies`, `skills`, `commands`, `models`, and `tools` modules via `@InjectRepository` for export/import flows.
