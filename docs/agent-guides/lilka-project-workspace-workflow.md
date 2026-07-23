# Former launch metadata

- Name: lilka-project-workspace-workflow
- Routing note: Use for Lilka project workspace work in `/Users/caleul/Documents/Work/Projects/lilka`, especially Code/Files scoping, project-local folder boundaries, file explorer/search/write behavior, project recordings, workspace chrome/layout, Board Tasks UI parity, and project-surface validation.

# Lilka Project Workspace Workflow

## First Pass

- Start in `/Users/caleul/Documents/Work/Projects/lilka`.
- Run `git status --short --branch` and preserve unrelated dirty work.
- Inspect current source before using memory-derived handles; this area changes quickly.
- For user-visible workspace bugs, trace both the UI hook/component and the server/router/use-case path before concluding a feature is complete.

## Code And Files Boundary

- Treat `project.localFolderPath` as a hard product boundary for scoped projects, not a default starting directory.
- Metadata alone is insufficient. Verify that the effective root reaches Code/Files UI state, search, diff, read, write, and explorer/listing requests.
- Grep these first for project-folder scoping work:
  - `src/client/lilka/features/code/CodePage.tsx`
  - `src/client/lilka/features/code/components/organisms/CodeSearchPanel/CodeSearchPanel.tsx`
  - `src/client/lilka/features/code/contexts/ProjectContext.tsx`
  - `src/server/lilka/filesystem/inbound/routers/filesystem.router.ts`
  - `src/server/lilka/filesystem/domain/use-cases/{list-directory,diff-files,search-files,write-file}.use-case.ts`
  - `src/server/lilka/filesystem/outbound/adapters/local-filesystem.adapter.ts`
  - `src/server/shared/modules/filesystem/file-validation.service.ts`
- For boundary bugs involving `/`, `/var`, `/private/var`, symlinks, or aliases, normalize with realpath before comparing roots. Prefix string checks on unresolved paths are a common false pass.
- If Code/Files still shows sibling folders, trace from `ProjectContext` and page hooks into filesystem DTO validation and adapter-level path resolution.

## Project Workspace Surfaces

- For project chrome/layout work, inspect `ProjectWorkspaceLayout.tsx`, `ProjectWorkspaceChrome.tsx`, project routes, sidebar navigation, and project-scoped providers together.
- For recordings, inspect the UI session state and server persistence/upload path together. Recent surfaces include `ProjectRecordingsView`, `RecordingPanel`, `RecordingIndicator`, `DesktopSourcePicker`, Electron preload/main APIs, `create-recording.use-case.ts`, `recording-upload.controller.ts`, and `recording.router.ts`.
- For global recording controls, keep `RecordingSessionsProvider` inside a router context when controls need navigation such as opening `/projects/{id}/recordings`.
- For chat/task subscription fixes, separate run lifetime from observer lifetime. Existing memory points to `ConversationGenerationRunService.subscribe(runId, signal, { fromEventIndex })` as the replay-safe seam.

## Apple Intelligence And apfel

- For Apple Intelligence provider work, inspect the live source under `src/server/lilka/apple-intelligence/` and `src/server/shared/modules/ai/` before changing seed or model-call behavior.
- `ApfelProcessManager` starts `apfel` with `--serve --port <dynamic-port>`, health-checks `/v1/models`, and exposes the dynamic base URL through `getBaseUrl()`. Do not hard-code `localhost:8080` into the seed path without rechecking current source and tests.
- `AppleIntelligenceSeed` discovers model IDs from apfel `/models`, syncs provider models, updates context window/tool/streaming flags, and migrates a legacy persisted `apple-intelligence` model name only when a single discovered model exists.
- Apple Intelligence currently uses an OpenAI-compatible adapter, but not every OpenAI call setting is supported. Route stream/generation settings through `AiCallSettingsPolicy.forModel()` and keep `topP`, `presencePenalty`, and `frequencyPenalty` stripped for `ProviderName.APPLE_INTELLIGENCE`. Also keep `reasoningEffort` out of Apple Intelligence provider options unless current source proves support.

## Validation

- Use focused `bunx biome check <touched files>` first.
- Regenerate tRPC when routers, DTOs, or server procedure surfaces change.
- Add focused unit tests for boundary behavior and client hooks when a bug spans server validation and UI state.
- Prefer targeted integration or E2E checks for Code/Files flows that involve filesystem writes, search results, or disk-change handling.

## Common Pitfalls

- Do not stop after adding a folder field to the project form; verify every read/search/write path remains inside the folder.
- Do not let the folder picker stay available in a scoped project after a root is already bound unless the product explicitly wants rebinding.
- Do not treat `RetriableError: [aborted] read ECONNRESET` as proof the implementation failed; re-check the files and tests after the interrupted agent/backend session.
- Do not collapse project-workspace work into the Lilka memory/improvement workflow. Use this guide for Code/Files, recordings, workspace chrome, Apple Intelligence/apfel, and project surface parity; use `lilka-memory-improvement-workflow` for memory extraction, Improvement Manager, prompts, and ACP boundaries.
