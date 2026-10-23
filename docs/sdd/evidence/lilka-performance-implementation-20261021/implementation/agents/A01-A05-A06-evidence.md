# Agent admission, team state and dialogue evidence

Product sources implement admission at every standard SDK provider call, ACP prompt phase and Copilot prompt/tool phase. The desktop pool is shared; team/provider caps and the cancelable oldest-eligible queue are separate constraints. Default policy is desktop=8, team=4, provider=4, queued=256; positive integer overrides use LILKA_EXECUTION_MAX_DESKTOP/TEAM/PROVIDER/QUEUED. These are policy defaults, not measured capacity claims.

A provider lease ends at stream EOF or acknowledged cancellation. Child/tool joins hold no inference slot. Process ownership and tool effects remain with their existing runtime owners. ACP accounting follows observable protocol inference/tool phases, not physical work hidden inside an opaque external provider.

Admission reserves before asynchronous journal I/O. The reservation includes initial/grant/cancel journal work; cancellation rejects promptly while unfinished storage remains charged. Dispatch checks the signal after grant and again after the durable beforeDispatch hook. Metadata identities are bounded to 256 UTF-8 bytes. AdmissionJournal has an explicit 1,024 pending write and 10,000 metadata row policy; it prunes only inactive phase records. A journal failure propagates and prevents future grants through that journal. Old epochs become interrupted before a new request can run, and are never automatically redispatched.

Team metadata and worker state/results are separated by lazy transactional storageVersion=2 migration. Per-worker reads/updates target one indexed row and use revision/CAS verification. Structural target indexing is cached only for the immutable in-memory plan; ownership, grants, scope and resolved engines are read again for each action. Grant queries select only the current targets. A stale processing receipt cannot replace a terminal receipt, and conflicting terminal outcomes fail explicitly.

Dialogue questions are committed before being exposed to the parent. Outcomes commit before resolving the worker promise. IDs are immutable; terminal/pending question IDs cannot reopen after retry/restart. Recovery returns interrupted old pending questions as cancelled without inference dispatch. Question/context/answer/error/reason bytes are bounded per run; reconstructed context has a separate atomic durable aggregate byte quota. Prompt provenance identifies question and subagent. Exceeding a quota produces an explicit error and adds no summary/model call.

## Executed validation

- H01 isolated agent primitives: 24 tests, 287 assertions, 820 ms (`A01-A05-A06-primitives.log`). Includes 1/4/16/40 requests over two teams; caps and oldest-eligible fairness; queued and post-grant cancellation; 1,000 acquisitions behind a blocked writer; observable journal failure; metadata retention; abort without a stream consumer; real loopback HTTP SDK parent → child → ask_parent → answer → child result → parent synthesis with all inference caps=1; real HTTP cancellation with no continuation dispatch.
- H01 real SQLite coordinator integration: 16 tests, 140 assertions, 4.70 s (`A05-coordinator-integration.log`). Includes initial/follow-up receipts, processing wait, failure, recovery, revoked grants before the next dispatch, and out-of-order receipt inspections.
- A targeted state test seeds 1,001 workers with 8 KiB unrelated results, confirms one indexed worker SELECT without a full worker/result query, and leaves the unrelated worker revision unchanged.
- Durable dialogue tests cover commit-before-idle-parent wake, terminal question ID replay, 2 MiB error quota rejection, restart quota continuity, and cancellation/restart without requeue.
- Earlier regression run of agent tests + real ACP stderr fixture + Copilot adapter tests + coordinator: 38 tests, 432 assertions, 4.59 s. The final modified source still requires the parent task's integrated typecheck and packaged application run.

## Interpretation limits

The SDK nested-loop test uses the real provider factory, real SDK tools, and loopback HTTP; it does not replace the product packaged-team UI test. Coordinator integration uses real SQLite with controlled runtime/executor fixtures. Copilot tests use the SDK boundary fixture, never a real account/model. No source change is declared packaged-accepted by these component results alone. The owning root task performs the final combined packaged run and acceptance matrix reconciliation.

## Additional SDK boundaries (2026-10-21)

Direct model instances in `PrepareConversationContextUseCase`, `FreeResourceReadinessService`, and `MemoryEngineIsolatedEvaluatorService` now use the same admission wrapper before the SDK dispatch. Their existing provider factories/security wrappers remain intact. Compaction is grouped by conversation, readiness by model, and evaluation by scope. Optional datasource injection preserves isolated constructors; production persistence uses `admissionJournalFor`.

- H01 compaction + readiness: 24 tests, 79 assertions, 427 ms; `lilka-quality-rYycev/artifacts`.
- H01 actual AI SDK isolated memory evaluation: 1 test, 21 assertions, 944 ms; `lilka-quality-O6trj7/artifacts`.
- Global TypeScript `tsc --noEmit --pretty false` with 4 GiB heap: exit 0; `/tmp/lilka-performance-implementation-20261021/typecheck-backend-extra-inference.log`.
- Additional A06 cancellation at the accepted byte ceiling: 13 tests, 73 assertions, 573 ms (`A06-cancel-ceiling.log`).

The compaction SDK call retains its preexisting absence of an explicit request deadline. Admission bounds concurrency and its queued count; it does not impose a provider deadline. Final packaged acceptance remains owned by the root task.
