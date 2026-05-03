# cowork

## Dependencies
- `filesystem` — consumed via `FilesystemContract`/`FilesystemAdapter` using exported use-cases (`ListDirectoryUseCase`, `ReadFileBinaryUseCase`, `GetFileStatUseCase`)

## Dependents
- `client/lilka/features/cowork`

## Contracts Exposed
None.

## Contracts Consumed
- `FilesystemContract` (local)
- `FileHasherContract` (local) — adapter uses Node `crypto`
- `FolderWatchContract` (local) — adapter uses `chokidar` with ref-counted path subscriptions

## Dependency Diagram

```mermaid
graph LR
  CoworkFeature -->|listFolderEnriched/diffFiles/subscribeFolderChanges| CoworkRouter
  CoworkRouter --> ListFolderEnrichedUseCase
  CoworkRouter --> DiffFilesUseCase
  CoworkRouter --> SubscribeFolderChangesUseCase
  ListFolderEnrichedUseCase --> FilesystemContract
  DiffFilesUseCase --> FilesystemContract
  DiffFilesUseCase --> FileHasherContract
  SubscribeFolderChangesUseCase --> FolderWatchContract
  FilesystemContract -.implemented by.-> FilesystemAdapter
  FileHasherContract -.implemented by.-> FileHasherAdapter
  FolderWatchContract -.implemented by.-> ChokidarFolderWatchAdapter
  FilesystemAdapter --> FilesystemModule
  ChokidarFolderWatchAdapter --> FileValidationService
```
