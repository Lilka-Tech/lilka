# 2026-07-27 Worktree Final Report Feature

## Classification

Implementation note.

## What shipped

Worktree tasks now: persist uncommitted changes on the task branch before cleanup, generate `agentFinalReport`, remove the worktree directory (branch kept), and notify via `TASK_REPORT_READY`.

Key files:
- `src/server/lilka/tasks/domain/services/git-worktree.service.ts` — `persistBranchChanges`, retry-safe `createWorktree`
- `src/server/lilka/tasks/domain/services/task-final-report.service.ts` — LLM report + fallback
- `src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts` — `finalizeWorktreeExecution` in outer `finally`
- `src/server/shared/types/message-generation.type.ts` — `WorkspaceContext.worktree`
- `src/client/lilka/features/task-workflow/components/AgentFinalReportPanel/`
- `NotificationType.TASK_REPORT_READY` + preference `taskReportReady`

## Validation

- `bun test test/unit/server/lilka/modules/tasks/` — 105 pass
- Worktree e2e unit: `execute-task-worktree.use-case.test.ts`, `git-worktree.service.test.ts`

## DB

New nullable columns on `task_entity`: `agentFinalReport`, `worktreeHeadSha`, `worktreePersistedAt`. Apply migration or sync if columns missing locally.

## Open gaps

- Report generated before merge/PR — text may not reflect merge outcome
- `TASK_REPORT_READY` only for agency tasks with report (standalone agent worktree uses generic completion)
- Inbox deep link requires `agencyId` in metadata
