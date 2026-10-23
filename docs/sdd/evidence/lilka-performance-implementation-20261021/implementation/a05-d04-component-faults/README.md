# A05 and D04 component fault gates

These fixtures exercise local production services with real file SQLite. They do not claim packaged UI acceptance or a full application process crash.

A05 uses `AcpDelegationReceiptsService.closeUnknown` and its actual SQL compare-and-swap. A running receipt rejects a stale creation clock and an active invocation. A project-owner change between authorization checks rolls back without closing the receipt. Two concurrent valid closures produce one winner and one exact state-conflict error. The persisted audit explicitly denies authorization to re-execute. The fixture supplies only the current-account dependency and minimal entity metadata; it does not implement an inference or tool executor.

D04 runs `NativeMemoryStoreService` and `NativeMemoryProjectionService` in an owned Bun child. The gate wraps the real `writeTextAtomic`: it first awaits the actual atomic filesystem write, then blocks before returning to projection checkpoint/outbox acknowledgement. The parent independently reads the committed document and its SHA-256 and observes the still-pending SQLite outbox. It sends SIGKILL only to its direct, live child and awaits the actual exit. A second process opens the same SQLite file and filesystem, converges without changing record ID, revision or document digest, drains the outbox, and proves that a further reconciliation performs zero SQL writes. Cleanup preserves the private root if owned exit cannot be confirmed.

Regressions:

- `test/harness/desktop/scenarios/agents/receipts-pending-cas.test.ts`
- `test/harness/desktop/scenarios/backend/memory-outbox-crash.test.ts`
- Child gate: `test/harness/desktop/fixtures/datasets/memory-outbox-crash-child.ts`

Final H01 focused run passed 2 tests with no failures after cleanup/path hardening (`/tmp/lilka-a05-d04-focused-final.log`, private artifacts `6ZouNS` and `aZgrU5`). The files are frozen. No product source changed for these gates. The initial 2/0 run remains antecedent evidence only.
