# cowork

## Purpose
Bring AI-assisted organization to the user's filesystem: classify files, suggest destinations, detect duplicates, surface smart folders.

## Responsibilities
- Enrich a directory listing with per-file classification (suggested destination + confidence)
- Run Scout classification in the background for recently viewed folders
- Classify a batch of file metas via the internal Scout agent
- Diff two files via SHA-256 to confirm duplicates
- Expose aggregated "smart folders" (to-organize, duplicates, screenshots, receipts)

## Domain Rules
- Classifications can come from persisted Scout jobs, the LLM fallback, or deterministic heuristics
- File access goes through `FilesystemContract` (wraps `filesystem` module), never raw `fs`
- Hashing uses SHA-256 (Node `crypto`) via `FileHasherContract`
- Scout cursors are profile-scoped so equal paths in different profiles do not share freshness state

## User Stories
- "As a user I accept Scout's suggested destinations to organize a messy Downloads folder."
- "As a user I verify that two files with similar names are actually identical before deleting."
