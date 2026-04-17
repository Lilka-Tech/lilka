# Packages Module

## Dependencies
- **lilka/agencies**: reads `AgencyEntity` for export and writes on import
- **lilka/agents**: reads/writes `AgentEntity` and `AgentToolPermissionEntity`
- **lilka/skills**: reads/writes `SkillEntity`, `SkillGroupEntity`, `SkillFileEntity`
- **lilka/models**: references `ModelEntity` when wiring imported agents
- **lilka/tools**: references `ToolEntity` for agent tool permissions
- **lilka/commands**: reads/writes `CommandEntity` bundled with agencies
- **lilka/steps**: reads/writes `StepEntity` bundled with agencies

## Dependents
- **marketplace/listings**: uses the `LilkaPackageSchema` to validate `packageJson` before a listing can transition to `published`

## Contracts Exposed
- `PackageExportService`: exports agencies, agents, skills as `LilkaPackage` documents
- `PackageImportService`: materialises `LilkaPackage` documents back into Lilka entities
- `PackageValidatorService`: validates `LilkaPackage` payloads against `LilkaPackageSchema`
- `PackageRouter`: tRPC router exposing `exportAgency`/`exportAgent`/`exportSkill` (queries), `importPackage`/`validatePackage` (mutations)

## Contracts Consumed
- TypeORM repositories for all bundled Lilka entities (via `TypeOrmModule.forFeature`)

## Dependency Diagram
```mermaid
graph LR
  Packages --> Agencies
  Packages --> Agents
  Packages --> Skills
  Packages --> Models
  Packages --> Tools
  Packages --> Commands
  Packages --> Steps
  Listings -->|LilkaPackageSchema| Packages
```
