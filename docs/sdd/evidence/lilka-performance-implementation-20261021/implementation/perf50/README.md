# PERF50 — Journal and canonical interruption prefix for inline children

V24 negative: `/private/tmp/lilka-quality-vfYFTv/artifacts/team-paired-cancel.json` recorded the persisted worker USER with zero worker runs, zero batches and zero parts; leader batches were also zero, root contained only six parent/tool-intent parts, and workerRootEvents was empty. The strict HTTP fixture had emitted the worker prefix and was held at its barrier. This proves an inline-child journal coverage gap, **not loss of an already-confirmed prefix**. The original driver assumed a worker journal existed. Progressive execute_tool consumed child progress without delivering it to the root journal; a child invoked the native runtime without the top-level journalling use case.

The implementation creates a dedicated conversation trace per persisted child conversation/generation, including principal ownership for global children with a nullable project. Each actual startStream invocation prepares a fresh logical model-call identity before inference; ask_parent resumes use a fresh call within the same child trace. The native MessageStreamChunk generator is journalled before the SDK conversion, preserving tools, reasoning and other raw evidence. The parent journal is never awaited by child cleanup.

A child JournalPartBuffer uses existing 16-part/64KiB batching and its existing timed flush, with global stream credits. EOF success flushes; explicit internal ask_parent/submit_result control stops may flush through markNormalStop. Unknown consumer return, abort, error EOF and thrown failures discard pending provisional parts and await the actual in-flight SQLite writer. A cancelled waiter never releases credit ahead of the writer.

Interrupted canonical materialization reads only the child's exact committed trace through digest/range/size validation. It uses a deterministic assistant UUID for all terminal outcomes and the existing atomic repository terminal API, now also supporting completed. An existing completed canonical row remains authoritative after a later cleanup/cancellation failure; both receipt copies derive their status and text from that canonical row. Message/batch/event correlation remains scoped to the exact child trace. Prefix joins and canonical SQL content hydration acquire credits before copies, capped at8MiB for that reconstruction, and transfer retention to the outer child owner before inner release. The actual adapter retains the child transcript under an8MiB owner until persistence/finalization settles; all reservations also use the existing shared32MiB aggregate and stage limits.

Inline children have no conversation_generation_run_entity row. The existing boot receipt recovery therefore recognizes exact owned child traces separately, invokes committed-prefix recovery without inventing a run, atomically reconciles both receipt sides, marks interrupted model calls abandoned/trace failed, and requires runtime_restart reconciliation. It does not dispatch inference. Existing completed canonical output remains authoritative. Existing receipt topology, principal/project, parent/source/target and generation identity guards remain in force.

Final focused validation:51 tests/250 assertions passed under H01, artifacts `/private/tmp/lilka-quality-gfKgI8/artifacts`. Six files:

- `test/integration/server/lilka/messages/inline-child-journal.integration.test.ts` (nine new cases).
- `test/integration/server/lilka/messages/persisted-subagent.integration.test.ts`.
- `test/harness/desktop/scenarios/agents/subagent-receipt-recovery.test.ts`.
- `test/harness/desktop/scenarios/backend/journal-prefix-review.test.ts`.
- `test/unit/server/lilka/modules/messages/outbound/adapters/subagent-executor.adapter.test.ts`.
- `test/harness/desktop/scenarios/backend/physical-full-recovery.test.ts`.

New coverage includes actual HTTP SDK cancellation with one accepted request, two-child isolation, real fileSQLite connection reopen without a run row, principal-bound global recovery and foreign-principal rejection, resumed call identities, immutable completed output, held actual SQLite settlement, default32MiB pressure and provisional/normal-control return boundaries. Unit connection reopen is not a SIGKILL. Packaged paired cancellation and real SIGKILL/restart remain separate required gates controlled by the root. No packaged acceptance is claimed here.

Source/test/harness formal freeze was declared after independent desktop review. V25 build/typecheck and packaged acceptance are pending at this documentation update. Earlier V24 CI/L2 receipts do not validate these new product inputs.
