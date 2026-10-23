# A03 conversation replay frontend

Source freeze: `A03-frontend-replay-source-freeze.json`. Product files are the conversation hook, bounded journal replay helper, state/parser reset, presentation-credit reset and message-list recovery status. The server owner provides bounded journal pages, absolute live event indexes and authoritative control snapshots.

On a ring resync the frontend resets its presentation/parser/source watermarks and rebuilds from ordered durable journal pages. One page is in flight; no parallel narrative/tool/subagent live queue is retained. Live transport continues only controls/progress with an absolute applied cursor. Narrative/tool/child presentation remains journal-authoritative until terminal drain, so an uncommitted B cannot arrive after live C in the visual parser. Existing presentation budgets still defer oversized previews with complete content recoverable from canonical history.

ACP historical journal events advance source offsets without reopening old requests. Current snapshots reconcile pending prompts using `snapshotEventIndex`; stale RPC snapshots cannot clear newer live requests, and retained historical live controls cannot override a newer snapshot. Live controls do not advance the durable narrative source reconciler. Closed-run input remains rendered by its independent latest-run query; request/version snapshot transitions trigger that authority to refresh.

The provider finish/live subscription completion does not settle a resyncing presentation early. The reader drains all committed pages, observes a terminal empty page, queries canonical history, verifies the completed assistant generation identity, then reconciles the actual run terminal status. A storage gap/network failure is surfaced, never treated as completed. Interrupted uncommitted bytes are not invented as durable data.

Reader ownership includes one AbortController. Teardown aborts the in-flight page RPC, canonical history RPC and terminal run RPC, clears retry/poll timers, unsubscribes the live transport and fences delayed results. Canonical temporarily unavailable retries bounded one operation at a time while the surface/run remains owned. No provider/model execution is restarted by this path.

Executed in H01 private subprocesses:

- Actual hook16 tests/94 assertions: `/private/tmp/lilka-quality-dmvc91/artifacts`. Includes provisional A, missed live interval, SQL AB followed by delayed C, live finish before journal terminal drain, exact canonical message ID once, newer ACP pending vs stale snapshot, stale retained control vs current snapshot, RPC abort when hidden, and previous cancellation/error/tool/queue/restart regressions.
- Replay helper3 tests/12 assertions: `/private/tmp/lilka-quality-rC6xf7/artifacts`. Ordered delayed commits, exact part cursor, owner teardown, canonical transient failure retry and never-resolving RPC abort.
- Reducer/source/SSR19 tests/65 assertions: `/private/tmp/lilka-quality-t58whc/artifacts`. Existing message attachment/checkpoint/reload behavior, delta semantics and source overlap regressions.

These are structural/behavioral evidence, not a CPU/RSS acceleration claim. Integrated typecheck and packaged acceptance remain coordinated by root.

## Closed executor integration correction

A completed closed executor persists checkpoint state rather than an assistant message. Terminal journal replay now accepts a completed, same-run and same-conversation canonical closed metadata snapshot when no assistant exists. A foreign snapshot remains deferred with an explicit canonical-state error. Original checkpoint bodies are never fetched by recovery. Actual hook regression: 18 tests / 102 assertions, `/private/tmp/lilka-quality-dvEKqQ/artifacts`.

ClosedExecutionDetails loads original checkpoint pages only after opening details and explicitly revealing the original document. It validates owner, sourceVersion, Unicode cursor and 64 KiB UTF-8 page ceiling before rendering, reserves 512 KiB for all resident representations, replaces rather than aggregates pages, aborts the RPC and releases cache/lease when closed. The waiting-input form stays mounted. DOM/SSR tests: 5 tests / 26 assertions, `/private/tmp/lilka-quality-mBkebn/artifacts`. Integrated typecheck and packaged validation remain root-owned and pending.
