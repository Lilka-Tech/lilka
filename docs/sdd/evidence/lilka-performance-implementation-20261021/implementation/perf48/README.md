# PERF48 — Physical SQLite FULL and terminal durability

## Failure and evidence

The strict packaged physical-volume scenario failed on V19 and V20. Real SQLite FULL was correlated to the exact conversation/run. After the fixture returned real disk capacity, the confirmed journal remained valid and immutable, but independent SQLite still found zero assistant messages and a running generation run after30 seconds. Local recovery/touch logs were insufficient evidence of commit. The V20 shutdown checkpoint also reported SQLITE_LOCKED.

Evidence: `/private/tmp/lilka-quality-gC82Z9/artifacts/storage-physical-full.json` (V19 exact predicates); `/private/tmp/lilka-quality-2hTpiR/artifacts` (V20 raw backend log and independent system sqlite3 observation). The five confirmed batches contained229,732 bytes, with a valid prefix and no forbidden final text. The unchanged canonical oracle correctly rejected the missing durable terminal state.

## Cause

The installed TypeORM SQLite driver caches a single QueryRunner. Its rollback implementation clears `isTransactionActive` and decrements `transactionDepth` only after the rollback query succeeds. A physical FULL can occur during COMMIT and invalidate SQLite's underlying transaction. TypeORM then attempts rollback against a transaction/savepoint that SQLite has already changed or retired; failed rollback leaves cached flags/depth stale. Later helpers formerly trusted those flags as ownership and could use nested SAVEPOINT or bypass a real transaction boundary. Locally successful reads/writes consequently did not prove an independently visible terminal commit.

The distinction from the earlier engine fixture matters: max_page_count caused FULL during allocation/INSERT and reproduced stale flags, but did not by itself reproduce the physical-volume visibility failure. The controlled HFS regression records the actual sequence `BEGIN → COMMIT → TypeORM ROLLBACK → repair ROLLBACK → probe BEGIN → probe ROLLBACK`, with genuine FULL during COMMIT. No fake SQL trigger, provider error text or foreign-connection PRAGMA is used as physical fault proof.

An initial diagnostic used an in-process Bun SQLite reader alongside node-sqlite3 and crashed with SIGBUS during cleanup. That crash is not attributed to product code. Its exact owned mount was rescued after confirmed host exit138, zero open files, matching image inode/path/nonce/volume UUID and a completed system sqlite3 read. The image was detached and preserved. Proof: `/private/tmp/lilka-quality-ulF0T9/artifacts/crash-rescue.json`. The final regression uses a finite separate `/usr/bin/sqlite3` process and closes it before detach.

## Product boundaries

- An early structured FULL record contains only fixed error code and conversation/run/execution/model-call IDs, before terminal recovery. It omits canonical content, SQL and parameters.
- The journal cancels provisional input and awaits actual SQL settlement before reconstructing confirmed parts. Failed canonical content comes from the durable journal, never an unconfirmed live tail.
- Persistence-only recovery shares the original error identity between the generation use case and run service's finally. It permits at most16 operation attempts and a five-second window to start attempts, with50–400ms delays. No inference, tool effect, provider fallback or automatic redispatch is retried.
- Interrupted assistants use a stable UUID and insert their terminal lifecycle/timestamps/execution ownership atomically. Identity-only reconciliation handles an ambiguous committed save without a duplicate INSERT or existing-transcript hydration. Existing terminal success is preserved.
- The SQLite coordinator repairs only an exclusive serialized owner whose slot began with no active outer transaction. It awaits the operation and TypeORM rollback. Raw ROLLBACK must succeed or produce the exact no-active-transaction result; a new BEGIN/ROLLBACK probe must succeed before cached state is reset and read back as inactive/depth0.
- Other repair/probe failures do not reset state. A bounded per-connection-handle poison descriptor blocks later writes. A real close/reinitialize supplies a new handle. No node_modules files were modified.
- Nested FULL latches on the owner, blocks subsequent nested helper writes and forces the outer boundary to fail even if an inner caller swallowed the error. A live external transaction without coordinator ownership is rejected without being rolled back. Legitimate owned nesting still shares the transaction.
- Retained payload and actual driver/stream ownership remain charged until real settlement. A retry window is not permission to abandon in-flight SQL.

Source: `src/server/shared/helpers/sqlite-write-coordinator.helper.ts`, `sqlite-storage-error.helper.ts`, `src/server/lilka/messages/domain/services/full-persistence-recovery.ts`, generation use case/run service and messages repository adapter.

## Verification before packaged V22

| Scope | Result | Evidence |
| --- | --- | --- |
| H01: transaction-state, persistence-recovery, actual UseCase committed-prefix/FULL/cancel, run-service and coordinator |54 pass,247 assertions | `/private/tmp/lilka-quality-VEfGpu/artifacts` |
| Host: owned32MiB HFS, three genuine FULL failures, every inactive/depth0 state, native independent visibility, zero-busy/log/checkpointed checkpoint |1 pass,16 assertions | `/private/tmp/lilka-quality-g26C3W/artifacts/sqlite-physical-transaction-state.json` |
| Coordinator and actual ACP/tool bootstrap concurrency |21 pass,91 assertions combined | `/private/tmp/lilka-quality-Je5yrR/artifacts` |

Test paths include `test/harness/desktop/scenarios/backend/physical-full-recovery.test.ts`, `sqlite-full-transaction-state.test.ts`, `sqlite-physical-transaction-state.test.ts`, the existing committed-prefix/run-service/coordinator tests and actual bootstrap integration tests. Cases cover stable identity after commit-then-observer failure, existing completed canonical preservation, permanent FULL exhaustion, non-FULL no-retry, shared attempt budget, run-finally recovery using the original error, actual input cancellation, swallowed nested FULL, preserved external transaction, failed-probe poison and actual connection reopen.

Independent desktop review found no material blocker in the coordinated paths. Product/test freeze preceded V22 fingerprint `bdd520a0c25f05a3f5e8d37a40be976ea083e86e26c657d1f4ec6bf8c514acbd`. These tests do not establish packaged acceptance. The V22 physical campaign was subsequently verified separately, as recorded below.

## Limits

If storage remains full beyond the finite recovery allowance, terminal durability can remain unavailable. The product preserves the primary FULL error, settles actual ownership and does not invent a successful durable outcome. The five-second allowance bounds new attempt scheduling; a genuinely pending SQLite operation remains owned until it settles. The coordinator does not claim exclusion over raw SQL actors or fire-and-forget callbacks that bypass its ownership contract. Physical process memory and logical retained-byte accounting remain distinct.


## Packaged V22 acceptance verified

The root-owned campaign passed the unchanged strict oracle on the actual V22 bundle. Archived evidence: `../candidate-v22-physical-full-positive/storage-physical-full.json`, the same directory's correlated native FULL record, backend log archive, fixture records, disk-pressure receipt and packaged cleanup report. Original artifacts: `/private/tmp/lilka-quality-UAyjvx/artifacts`.

All canonical predicates are true: immutable prefix, valid journal, confirmed prefix, forbidden final absent, one failed assistant, canonical equality with the journal, one run and terminal run error. The five committed batches contain229,732 UTF-8 bytes; journal SHA-256 is `04a1759ec710a90aecf5a89ae8c0920a58bbeaee7b98ac3cae4b2d17b69db97f`. The failed assistant materializes that exact confirmed narrative. The strict fixture accepted one request, the upstream closed, and cleanup confirmed16 owned processes with zero remaining. The harness did not invoke a private application fault hook, inspect/resume repair or another inference to obtain terminal state.

This is packaged acceptance of the physical FULL recovery variant, not a statement that all performance work or every campaign is complete. CI158 is still running at this documentation update; no global CI result is claimed.
