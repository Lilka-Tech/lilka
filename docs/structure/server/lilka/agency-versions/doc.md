# agency-versions

## Dependencies
- `agencies` — consumed via `AgencySnapshotterContract` / `AgencyRestorerContract` (adapters inject the exported use-cases)
- `steps` — consumed via the same contracts (adapters inject `Query/Create/Update/DeleteStepUseCase`)

## Dependents
- `client/lilka/features/console` — VersionsTab in the AgenciesView

## Contracts Exposed
None externally. Use-cases `QueryVersionsByAgencyUseCase`, `CreateVersionUseCase`, `RevertToVersionUseCase`, `DiffVersionsUseCase`, `QueryVersionByIdUseCase` are exported for future integrations.

## Contracts Consumed
- `AgencySnapshotterContract` (local) — implemented by `AgencySnapshotterAdapter` which calls `AgencyModule` and `StepsModule` exported use-cases
- `AgencyRestorerContract` (local) — implemented by `AgencyRestorerAdapter` with the same strategy

## Dependency Diagram

```mermaid
graph LR
  Console -->|queryVersionsByAgency/createVersion/revert| AgencyVersionRouter
  AgencyVersionRouter --> CreateVersionUseCase
  AgencyVersionRouter --> RevertToVersionUseCase
  AgencyVersionRouter --> DiffVersionsUseCase
  CreateVersionUseCase --> AgencySnapshotterContract
  RevertToVersionUseCase --> AgencyRestorerContract
  AgencySnapshotterContract -.implemented by.-> AgencySnapshotterAdapter
  AgencyRestorerContract -.implemented by.-> AgencyRestorerAdapter
  AgencySnapshotterAdapter --> AgencyModule
  AgencySnapshotterAdapter --> StepsModule
  AgencyRestorerAdapter --> AgencyModule
  AgencyRestorerAdapter --> StepsModule
```
