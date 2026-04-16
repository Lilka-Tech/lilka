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
