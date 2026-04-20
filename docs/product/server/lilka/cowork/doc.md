# cowork

## Purpose
Bring AI-assisted organization to the user's filesystem: classify files, suggest destinations, detect duplicates, surface smart folders.

## Responsibilities
- Enrich a directory listing with per-file classification (suggested destination + confidence)
- Classify a batch of file metas via the internal Scout agent
- Diff two files via SHA-256 to confirm duplicates
- Expose aggregated "smart folders" (to-organize, duplicates, screenshots, receipts)

## Domain Rules
- Classifications can come from the LLM (Scout) or from a heuristic fallback when SCOUT_ENABLED is off or the call fails
- File access goes through `FilesystemContract` (wraps `filesystem` module), never raw `fs`
- Hashing uses SHA-256 (Node `crypto`) via `FileHasherContract`
- `smartFolders` counts are currently placeholders (0) until a `FileClassificationEntity` persists per-file results

## User Stories
- "As a user I accept Scout's suggested destinations to organize a messy Downloads folder."
- "As a user I verify that two files with similar names are actually identical before deleting."
