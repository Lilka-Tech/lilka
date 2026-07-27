# 2026-07-27 Agency Compaction And Task History Evidence

## Classification

Finding Note.

## Evidence

- Repo state: `/Users/caleul/Documents/Work/Projects/lilka` on `dev...origin/dev [ahead 7]` with dirty UI files in `src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx` and `src/client/lilka/components/molecules/SearchInput.tsx`.
- Recent commits inspected:
  - `bebeb8ef feat(context): implement context-aware mid-generation compaction`
  - `e25875ee fix(compaction): address review findings — scale tokens, truncate inputs, resilient fallback`
  - `ad1004e5 feat: add send_task nudge retry, LM Studio metadata enrichment, and stronger guidelines`
  - `7ce17af9 feat(ui): show original task input as fixed header + full prompt in step input`
  - `54f29ba1 fix(ui): use existing FileText icon instead of non-existent Edit icon`
- `docs/specs/context-aware-compaction.md` describes the shift away from fixed `MAX_AGENT_STREAM_STEPS` behavior toward context-window-aware agency execution and compaction.
- `src/server/lilka/messages/domain/services/mid-generation-compaction.service.ts` uses the active `LanguageModel`, a checkpoint prompt, retained recent steps, a 20% retained-step context budget, a 25% summary-token ratio capped at 2048 tokens, and 4000-char truncation for tool inputs/outputs.
- `src/server/lilka/messages/domain/services/conversation-compaction.service.ts` now tries `agentModel` first for summaries, then falls back to Memory Manager config.
- `src/server/lilka/tasks/domain/services/task-step-traversal.service.ts` contains the one-time nudge retry when a step finishes without `send_task`, then routes valid resulting `send_task` calls or fails the task.
- `src/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.tsx` passes `hydratedTask.input` into `TaskExecutionHistory` as `originalTaskInput`.

## Guidance Impact

Future Lilka agency/task debugging should inspect compaction, `send_task` routing, and task history UI together. Passing a unit or UI check alone does not prove the agency flow is correct if the local model still truncates context or the traversal service fails after the nudge path.

## Open Gaps

- This note did not run the Lilka test suite or Electron UI. Treat the guidance as source-backed routing, not runtime validation.
