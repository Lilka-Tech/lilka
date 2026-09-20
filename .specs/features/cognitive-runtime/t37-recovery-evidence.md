# T37 — persisted Agency recovery, REG-045

## Outcome

A deterministic HTTP inference fixture runs two Agents through the production Nest runtime, AI SDK, Agency traversal, send_task executor, recovery service and SQLite repositories. The first step completes and transfers a random marker. The second step encounters a controlled HTTP 500. Its durable record is then deliberately converted to a running visit with an expired lease, simulating process loss. Production recovery resumes it with the original transferred input and its own explicit policy engine, without repeating the first step or its tool effect.

Only the inference transport and simulated process-loss snapshot are fixtures. The task executor, recovery service, policies, tool execution, state transitions, message history, event persistence and DB are production code. This does not claim a live inference-provider recovery test.

## RED

`bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime/cognitive-agency-recovery.integration.test.ts`

- Initial outcome: 0 pass / 1 fail / 10 assertions.
- Log: `/tmp/lilka-cognitive-t37-recovery-first.log`.
- Expected resumed step input: random `recovery-evidence-...` marker passed through send_task.
- Actual resumed step input: empty string.
- Cause: `TaskRepositoryAdapter.prepareForResume` removed the interrupted running record before `resolveExecutionCheckpoint` could read its original input. The fallback took the previous step's textual output, which was empty because send_task carried the instruction.

## Repair

- `TaskRepositoryAdapter.prepareForResume` clears the expired ownership/lease and queues the task while preserving step records.
- `ExecuteTaskUseCase` gives complete records to checkpoint resolution, while the next execution runtime uses the existing `stripStaleRunningStepExecutions` helper. The completed records and prior attempt counters remain intact; no schema or migration is introduced.
- Production files were clean before the localized edit. No unrelated source was overwritten.

## Assertion map (after phase extraction)

`test/integration/server/lilka/cognitive-runtime/cognitive-agency-recovery.integration.test.ts`:

- 153–168: actual first step and handoff complete; second step fails at controlled transport boundary; original input contains marker.
- 173–201: documented stale-lease fixture; actual prepareForResume preserves interrupted input and completed record and clears ownership. The same production recovery service subsequently performs its own atomic requeue.
- 210–217: production recovery completes; first completed record unchanged; resumed step completes with same original input/attempt; no stale running visit survives and first completion is not duplicated.
- 218–227: only reviewer's exact model is called after recovery; restored Agent has explicit review-engine policy while its legacy model deliberately differs.
- 230–244: original tool result unchanged; exactly two completed assistant messages; resumed send_task effect present; loop events exactly requested/completed with reviewer engine/name/agent attribution and explicit source; event IDs survive in the execution journal.
- 247–259: scenario orchestrates actual execution, stale recovery and readback; alternate inference stubs were never called.

## GREEN gates

- `bun run test:bounded -- bun test` followed by 11 relevant files: **55 pass, 0 fail, 285 assertions**, exit 0, 3.33 s. Log `/tmp/lilka-cognitive-t37-recovery-regression.log`.
- Files include new persisted recovery; existing persisted cognitive Agency loopback and closed orchestration; recovery service, checkpoint, traversal, step state, retry, executor and repository units; persisted history-result revocation.
- `bun run typecheck`: exit 0. Log `/tmp/lilka-cognitive-t37-typecheck.log`.
- Focused Biome: exit 0, no changed formatting pending. Existing three warnings in ExecuteTaskUseCase retained (two prior non-null assertions and one pre-existing unused parameter); no new warning added.
- Isolated clean worktree `/tmp/lilka-cognitive-recovery-gate`, detached `f78a7db23`, has exactly the five T36 files and three T37 files copied from REAL. Dependencies use a node_modules symlink; outputs belong to this worktree.
- Standard `bun run test:manifest`: exit 0, 1266 files / 1172 batches. Only the new recovery integration test was added; none removed. Log `/tmp/lilka-cognitive-t37-clean-manifest.log`.
- Clean affected gate: **55 pass / 0 fail / 285 assertions**, exit 0, 3.19 s. Log `/tmp/lilka-cognitive-t37-clean-focused-final.log`.
- Initial clean check found one new critical complexity finding in the long integration test. The test was separated into interruption, checkpoint, outcome, policy and audit helpers without altering assertions; no production change was needed.
- Final `bun run check`: **exit 0**, React 100 / Nest 94 / Fallow 66.7; no baseline changes. Log `/tmp/lilka-cognitive-t37-clean-check-final.log`.
- `bun run build`: **exit 0**, renderer/website/server outputs generated inside the owned clean worktree. Log `/tmp/lilka-cognitive-t37-clean-build.log`.
- `git diff --check`: exit 0. No staging or commits.
- Final byte comparison confirms all three T37 files and T36 editor/test match REAL. During the gates, the three REAL locales acquired four unrelated `chat.workspace.local.*` keys; these later edits were not copied into the validated snapshot. The five originally authorized T36 files remain the inputs used by these gates.

Exact source/test manifest: `/tmp/lilka-t37-runtime-files.txt`.
