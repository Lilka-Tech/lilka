# cowork

## Dependencies
- `filesystem` — consumed via `FilesystemContract`/`FilesystemAdapter` using exported use-cases (`ListDirectoryUseCase`, `ReadFileBinaryUseCase`, `GetFileStatUseCase`)
- `messages` (global) — provides `AiPort` used by `ScoutClassifierAdapter`
- `shared/common/env` — provides `EnvAdapter` for SCOUT_* configuration

## Dependents
- `client/lilka/features/cowork`

## Contracts Exposed
None.

## Contracts Consumed
- `FilesystemContract` (local)
- `ScoutClassifierContract` (local) — adapter uses `AiPort` + `EnvAdapter`, with heuristic fallback
- `FileHasherContract` (local) — adapter uses Node `crypto`

## Dependency Diagram

```mermaid
graph LR
  CoworkFeature -->|listFolderEnriched/classifyBatch/diffFiles/smartFolders| CoworkRouter
  CoworkRouter --> ListFolderEnrichedUseCase
  CoworkRouter --> ClassifyBatchUseCase
  CoworkRouter --> DiffFilesUseCase
  CoworkRouter --> QuerySmartFoldersUseCase
  ListFolderEnrichedUseCase --> FilesystemContract
  ListFolderEnrichedUseCase --> ScoutClassifierContract
  ClassifyBatchUseCase --> ScoutClassifierContract
  DiffFilesUseCase --> FilesystemContract
  DiffFilesUseCase --> FileHasherContract
  FilesystemContract -.implemented by.-> FilesystemAdapter
  ScoutClassifierContract -.implemented by.-> ScoutClassifierAdapter
  FileHasherContract -.implemented by.-> FileHasherAdapter
  FilesystemAdapter --> FilesystemModule
  ScoutClassifierAdapter --> AiPort
```
