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
- For agency task execution and long-running local-model steps, keep context-window handling, `send_task` routing, and task history UI together. Current seams include `src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts`, `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`, `src/server/lilka/messages/domain/services/mid-generation-compaction.service.ts`, `src/server/lilka/messages/domain/services/conversation-compaction.service.ts`, `src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts`, `src/server/lilka/tasks/domain/services/task-step-traversal.service.ts`, `src/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.tsx`, and `src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx`.
- When validating agency step failures, check whether a step truly ended without `send_task` after the nudge retry path before routing to the fail step. The traversal service intentionally gives one explicit nudge, then processes any resulting `send_task` routes or fails with the agent's last output.
- The task history panel should preserve both the original mission and per-step prompt/input. `AgencyConversationExecutionPanel` passes `hydratedTask.input` as `originalTaskInput`; `TaskExecutionHistory` renders it separately from each step input so agents/debuggers can compare the mission against transformed handoff instructions.

## Agency Flow Canvas And Routes

- For agency graph editing, start with `src/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView.tsx`, `src/client/lilka/features/console/views/AgenciesView/EditorTab.tsx`, and `src/client/lilka/features/console/components/InspectorPanel/InspectorPanel.tsx` before editing lower-level step state.
- Treat arrows as workflow-owned transitions. A single `allowedNextStepId` is sequential continuation; multiple `allowedNextStepIds` fan out automatically; agents should not be prompted to choose one branch with `send_task`.
- For runtime semantics, keep `src/server/lilka/tasks/domain/services/task-step-traversal.service.ts` and `src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts` aligned. The prompt text currently tells fan-out sources that output is distributed automatically, and parallel child branches that the parent waits and forwards the combined result.
- Shared downstream targets are joins. Validate that every branch converges on exactly one common next step or an explicit decision step; divergent branch routes should be treated as a workflow design error, not silently accepted.
- `parentId` groups are legacy-compatible parallel containers. Do not reintroduce a model where the parent is a non-executing container when the current graph uses direct multi-edge executable branches.
- Edge deletion is connection-only: deleting an arrow should remove that `allowedNextStepId` without deleting either step.
- Dogfood the visible Electron flow after canvas changes. Expanded step cards, bottom text/actions, connector dots, long curved routes, drag previews, zoom-out, and full-height canvas inheritance must be visually usable; static checks alone are not enough for this surface.

## Agency Execution ADRs

- For durable trace/debug, compaction, worktree lineage, task revision, or terminal tool semantics, read the proposed architecture ADRs in `docs/adr/` before changing prompts or task execution state. The current set is `0001-durable-execution-traces-and-debug-surface.md`, `0002-append-only-context-checkpoints.md`, `0003-workspace-lineage-and-asynchronous-promotion.md`, and `0004-autonomous-task-collaboration-protocol.md`.
- Treat the ADRs as proposed architecture, not proof of current implementation. Verify the live source before claiming that `ExecutionTrace`, `ContextCheckpoint`, `WorkspaceLineage`, `TaskRevision`, `post_task_comment`, `list_task_comments`, or `finish_task_with_status` already exists.

## Apple Intelligence And apfel

- For Apple Intelligence provider work, inspect the live source under `src/server/lilka/apple-intelligence/` and `src/server/shared/modules/ai/` before changing seed or model-call behavior.
- `ApfelProcessManager` starts `apfel` with `--serve --port <dynamic-port>`, health-checks `/v1/models`, and exposes the dynamic base URL through `getBaseUrl()`. Do not hard-code `localhost:8080` into the seed path without rechecking current source and tests.
- `AppleIntelligenceSeed` discovers model IDs from apfel `/models`, syncs provider models, updates context window/tool/streaming flags, and migrates a legacy persisted `apple-intelligence` model name only when a single discovered model exists.
- Apple Intelligence currently uses an OpenAI-compatible adapter, but not every OpenAI call setting is supported. Route stream/generation settings through `AiCallSettingsPolicy.forModel()` and keep `topP`, `presencePenalty`, and `frequencyPenalty` stripped for `ProviderName.APPLE_INTELLIGENCE`. Also keep `reasoningEffort` out of Apple Intelligence provider options unless current source proves support.

## Context-Aware Compaction

- For context-window regressions, start from `docs/specs/context-aware-compaction.md` and then verify the current implementation. The recent design replaced fixed agency step limits with context-aware compaction around 70% of the model `contextWindow`, using the same agent model for both conversation and mid-generation summaries when possible.
- Mid-generation compaction keeps a compacted summary plus recent retained stream parts. Check `MidGenerationCompactionService` constants before changing behavior: retained steps target 20% of context, summaries cap at 25% of context or 2048 tokens, and tool inputs/outputs are truncated to 4000 chars for the compaction prompt.
- Conversation compaction now tries the agent model first and falls back to Memory Manager config only if that fails or is unavailable. Do not assume Memory Manager is the primary compaction model without re-reading `ConversationCompactionService`.
- LM Studio context length can come from `/api/v0/models` as `loaded_context_length` through `ModelsSeed.enrichLmStudioModels`; verify persisted `ModelEntity.contextWindow` when compaction thresholds look wrong.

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
- Do not reintroduce a fixed `MAX_AGENT_STREAM_STEPS`-style cap as the primary safety mechanism for agency execution without checking token-aware compaction first.
- Do not swap icon names in the task history UI without confirming the local `Icon` component supports them; a recent fix had to use an existing file icon after a non-existent edit icon was referenced.
- Do not claim agency Flow work is complete from Biome/typecheck alone. Re-open the actual graph with expanded cards and multi-edge routes before saying the canvas or fan-out behavior is verified.
