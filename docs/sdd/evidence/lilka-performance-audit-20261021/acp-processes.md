# ACP processes audit — 2026-10-21

Read-only source/installed artifact/log investigation. No real ACP provider launched. Tests use mocked transports and local test subprocess fixtures. No source files edited.

## Confirmed design costs and weaknesses

1. **Opening a conversation can start up to two ACP processes without submitting a prompt.** `src/client/lilka/hooks/useAcpWarmSession.ts:136` invokes ensure during hook effect. Server warms the primary, then proactively prepares one successful standby from later ACP providers (`src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96-118`). Failing candidates may be tried sequentially. Retained warm process is intentional, but consumes provider resources while chat is idle. Heartbeat is every 30s idle / 1s busy (`useAcpWarmSession.ts:36,235-245`), recursively retaining standby (`acp-warm-session.service.ts:289-294`). TTL 90s with pruning every 30s only affects sessions without continuing heartbeats (`:62,79,436-443`). No global session/process concurrency cap in service. This confirms background cost; does not establish measured CPU of a provider.

2. **Unbounded stderr retention in backend heap.** Every stderr chunk appends to a string retained for entire live connection (`src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1123,1223-1225`), including warm connections. Discovery has separate same pattern (`:2501-2503`). A chatty or broken ACP can grow RAM without bound; logging `connection.stderrOutput.trim()` after prompts (`:803-804`) may repeatedly emit the accumulated lifetime output. Confirmed implementation weakness; actual excessive bytes in user's session not measured. Native terminal output has truncation (`:1923-1926`), so distinguish those paths.

3. **Normal provider termination only signals direct child once.** Normal launch has `detached: false`; kill sends SIGTERM to child and treats child.killed as terminal state (`src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts:59-85`). No grace timeout, SIGKILL fallback, descendant enumeration, or wait-for-exit in this manager. Isolated evaluation instead signals process group SIGKILL. `closeConnection` calls kill but does not await actual process exit (`acp-stream.adapter.ts:1378-1408`). Therefore a provider ignoring SIGTERM or wrapper-spawned descendants can remain alive; this is a confirmed cleanup gap, but no actual leaked provider confirmed in current machine snapshot. Warm release deletes ownership records before closing and swallows cleanup errors (`acp-warm-session.service.ts:339-353`), further reducing ability to retry cleanup. Conversation deletion uses stricter close-before-delete path (`:191-205`).

4. **Retries can amplify startup cost.** Connection retries transient setup failures up to 3 attempts (500ms and 1500ms delays), classifying initialize/session-new/internal-error/launch failures (`acp-stream.adapter.ts:1064-1097`). Provider fallback plus standby can add additional sequential launches. Actual production log from 21/10 06:21 shows opencode warm spawn, kill around 20s later, retry warning and warm failure, followed by grok spawn on subsequent selection. This confirms warming occurs during ordinary conversation opening but does not independently prove recurrent startup loop.

## Safeguards verified

Same scope/fingerprint reuses warm connections, simultaneous warm calls share warmPromise (`acp-warm-session.service.ts:135-146`). Scope switches release; release during initialization closes late connections (`:403-408`). Busy releases defer until prompt completes (`:330-336`). Abort ownership is detached after initialization to avoid expiring ready warm process. Cancellation tests pass. Warm service teardown clears timer but releases fire-and-forget (`:82-86`); deterministic shutdown waits are absent here.

## Installed artifact

Inspected `/Applications/Lilka.app/Contents/Resources/runtime/server/main.js`. Minified code includes same primary+standby, 90s TTL/30s cleanup, direct-child SIGTERM, and unbounded `stderr.on("data",Y=>{d.value+=Y.toString()})`. These particular weaknesses are present in installed app, not merely newer checkout. Not claiming entire installed server equals checkout; semantic inspection only. Installed app.asar and repository dist-electron-out app.asar were previously SHA256-identical.

## Validation executed

- `bun test test/unit/server/lilka/modules/messages/domain/services/acp-warm-session.service.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-process-manager.adapter.test.ts`: **16 pass, 0 fail**, 99 assertions, ~812ms. Local Bun interval subprocess fixture only, no real provider.
- `bun test test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts`: **69 pass, 1 skip, 0 fail**, 234 assertions, ~1041ms. Includes real local `test/shared/acp-runtime-regression-agent.mjs` fixture for two turns/cancellation/continuation; no provider network call. Skip is native-terminal sandbox-unavailable branch.

These tests verify lifecycle happy path and cancellation but do not cover SIGTERM-ignoring descendants, global session caps, stderr byte budgets, or sustained warm resource use. Recommended next measurements: attribute process-tree CPU/RSS to primary/standby separately and measure stderr rate; reproduce cleanup under controlled local wrapper/grandchild fixture before implementation. No edits authorized in this audit.

## Controlled cleanup reproduction (additional)

Executed real `AcpProcessManager` with an exclusive local Node fixture (`acp-ignore-term-fixture.cjs`) registering `process.on('SIGTERM', () => {})` and a timer, no provider services. Probe: `bun /Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/acp-ignore-term-probe.ts`. Raw observed output transcribed in `acp-ignore-term-results.jsonl`.

- After readiness and `manager.kill()`, wait 350ms: PID 54065 `child.killed=true`, `exited=false`, `alive=true`, `exitCode=null`, `signalCode=null`.
- Second `manager.kill()` and 150ms: still `exited=false`, `child.killed=true`; manager termination guard suppresses further signaling.
- Guaranteed finally cleanup `process.kill(fixturePid, 'SIGKILL')`: `alive=false`, `exited=true`, `signalCode=SIGKILL`.

This reproduces ineffective cleanup for a SIGTERM-ignoring direct child using production manager. No grandchildren created and no real app/provider process touched. It establishes an exploitable resource-lifecycle weakness under controlled fixture, not an observed production leak or cause of user's fans.

## Independent critical review of frontend report

Reviewed `frontend-streams.md`, source and microbenchmark JSONL. Verified `useConversationStream.ts:1016-1030` constructs snapshots and maps all tools/parts before `setStreaming`, `:1375-1395` unconditionally computes structured error for each tool, and parser JSON.parse at `infer-tool-output-status.ts:38-42`. Main cost claim holds even when tool status is already populated because error parsing remains unconditional. `stream-event-state.ts:230-235` does scan growing rawText for marker each delta and reparses full accumulated string once marker exists. Report appropriately limits microbench to synthetic Bun measurements and does not equate aggregate benchmark seconds with one UI frame. No basis to call retained frontend state a proven leak. A shader/static-source cost does not establish actual active effect; retain parent's active-effect/A-B evidence requirement. Catalog heavy-preset previews are already static per report, so never claim all presets run live WebGL simultaneously.

## Independent critical review of backend report

Reviewed `agents-backend.md`, `agents-probe.ts`, `agents-probe-results.jsonl`, `run-retention.ts` and `run-retention.json`. Source spot-check confirms `AcpTeamCoordinatorService:148-162` performs full validate(plan) inside each worker wait loop before 500ms sleep; quadratic validation interpretation is justified. Probe correctly counts repository/settings/hydration calls, not actual SQL operations. Report explicitly preserves this distinction and avoids assuming exactly two rounds per second.

Source `conversation-generation-run.service.ts:229-248,838-848` confirms append-all event retention, active-run pruning exclusion, completed TTL/count limits; report correctly calls this retained payload, not proven leak. Retention probe final RSS ~138MiB after clearing does not imply leak: GC heap fell from ~50MiB parallel to ~22MiB final and allocator-resident pages may persist. Include only as fixture memory scaling, not reclaimed-memory failure.

Inline leader mock probe demonstrates 40 concurrent workers and producer progress while consumer paused; this supports no admission/backpressure in that path. Cooperative cleanup activeAfter=0/pendingQuestions=0 contradicts any blanket orphan-worker assertion. Limits at depth/steps/round-trip are recognized by report and do not cap width within one leader step. No material contradiction identified in backend findings; global absence claims should remain scoped to inspected execution paths.
