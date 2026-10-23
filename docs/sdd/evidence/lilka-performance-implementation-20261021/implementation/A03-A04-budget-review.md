# A03/A04 bounded live transport and diagnostic storage

The review found two concrete omissions: conversation live events and each `node:events.on` listener queue retained payloads without byte accounting; durable diagnostic response/trace/snapshot storage had no aggregate quota. Both were implemented. The packaged application has not been launched by this agent.

Conversation windows retain at most 256 KiB and 512 events per run and 4 MiB across windows, charged to the shared 32 MiB aggregate. A subscriber holds at most one separately charged event. Wake-only listeners replace payload queues. Absolute observation indices expose eviction explicitly through `stream-resync-required`; they never claim that an uncommitted provisional part became durable. The conversation/run-scoped SQL replay API reads bounded journal pages. The frontend owns continuous committed replay through terminal, current pending controls and source-offset reconciliation. Restart/cancel may discard uncommitted provisional data; the confirmed journal prefix remains authoritative.

Diagnostic storage defaults to 256 MiB of logical variable field bytes plus fixed row overhead and one million logical rows. Each trace/model lifecycle pre-reserves 4 KiB and one terminal row. Unique bounded terminal controls use that reservation. Every variable SQL field is counted, including identifiers such as `sourceReference`, `toolCallId` and `idempotencyKey`; fixed internal UUIDs/status/numbers/dates have SQL length guards. Terminal admission checks the complete row against 4 KiB and payload/redaction metadata against 1 KiB. Full-quota large terminal diagnostics become an explicit omitted descriptor; lifecycle status still commits. Normal generation cannot switch providers after a storage/capacity failure.

Triggers update counters atomically, including rollback, updates, deletes and concurrent connections. Context snapshot metadata and full content-addressed bodies share the same quota when present. Late-discovered snapshot tables add existing rows exactly once. Partial schema fixtures are explicitly unsupported for installation until the four core diagnostic tables exist. Owner deletion requires deleting dependent events first, preventing an uncharged reserved terminal from remaining after its owner is removed. No content is automatically purged.

The quota is not a physical SQLite file, WAL, index, filesystem snapshot or backup quota. Canonical messages, functional compaction checkpoints and functional closed/subagent state have their own contracts and limits; this counter covers diagnostic storage only.

Focused evidence:
- A03 live window and existing run/subscribe regressions: 32 passed, 320 assertions; `A03-live-window.log`.
- Final A04 SQL fixtures and project deletion compatibility: 13 passed, 88 assertions; `A04-diagnostic-storage-budget.log`. Includes quota-full NULL→UUID prefix correlation, terminal persistence, two SQLite writers, injected SQLITE_FULL rollback/retry, late snapshot accounting and terminal owner deletion. Actual project-owned diagnostic deletion removes dependents before owners; rollback preserves all rows/counters and a foreign project trace remains intact.
- Actual generation fallback/resource fence plus storage tests: 43 passed, 157 assertions; `A04-resource-effect-fence.log`.
- An intermediate eight-file run had 84 passing cases and one closed-trace projection assertion failure. This was not an observed OOM. Its log is preserved; the backend agent owns the metadata/detail contract correction and canonical trace assertions. Do not describe that intermediate run as entirely passing.

Global typecheck, final combined CI attestation and packaged V9 scenarios remain root-owned gates. Prior focused passes do not replace those gates.
