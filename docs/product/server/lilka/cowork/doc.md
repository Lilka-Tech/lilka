# cowork

## Purpose
Expose a direct filesystem workspace for Cowork: list folders, compare duplicates, and keep the active folder fresh through an ephemeral live watcher.

## Responsibilities
- Return a plain directory listing from `FilesystemContract`
- Diff two files via SHA-256 to confirm duplicates
- Stream direct-child change events for the currently open folder while the Cowork page is mounted
- Keep manual folder reload as the fallback when live updates fail or the user wants an explicit refresh

## Domain Rules
- File access goes through `FilesystemContract` (wraps `filesystem` module), never raw `fs`
- Hashing uses SHA-256 (Node `crypto`) via `FileHasherContract`
- Cowork does not run background scanners, schedulers, recursive watchers, or implicit analysis jobs
- Folder watchers are subscription-scoped and close when the last subscriber leaves the watched path

## User Stories
- "As a user I leave Cowork, come back, and see the same folder already refreshed."
- "As a user I verify that two files with similar names are actually identical before deleting."
