# cowork

## Stack
- **chokidar** — direct-child watcher used only while a Cowork folder subscription is active
- **Node `crypto`** — SHA-256 hashing in `FileHasherAdapter`

## Environment Variables
None.

## External Integrations
- Local filesystem (via `filesystem` module)

## Ports Used
- `FilesystemContract` (module-local) wraps exported use-cases from `filesystem`
- `FileHasherContract` (module-local) hashes files for duplicate checks
- `FolderWatchContract` (module-local) wraps the subscription-scoped chokidar watcher
