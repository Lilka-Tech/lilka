# Scripted ACP fixture (test-only)

`createAcpFixtureEndpoint` creates a private scenario file and loopback TCP control socket. Configure the real app ACP provider using returned absolute `command` and `args`; no replacement of renderer, backend or ACP adapter is required. `launchAcpFixture` is the direct stdio contract test convenience and accepts an injected `spawn(command,args,options)` for the H01 supervisor (raw ChildProcess or `{child}`). Pass an explicit isolated environment. OS egress isolation belongs to H01; this helper alone is not a hermeticity guarantee.

Scenario version 1 requires `id`, `watchdogMs` (100–60000) and explicit nonempty `turns`. Each turn accepts exact `expectedText` and ordered steps: text, reasoning, tool, tool-update, wait, barrier. Missing/extra/unexpected prompts return JSON-RPC error, never an implicit successful model response. Each new session has its own turn cursor. No external ACP or model is used.

Example: `{version:1,id:'two-turn',watchdogMs:60000,turns:[{expectedText:'one',steps:[{type:'text',text:'FIRST'}]},{expectedText:'two',steps:[{type:'text',text:'SECOND'}]}]}`.

Protocol stdout is JSON-RPC only. Recorder/control uses a separate nonce-bound Unix socket (or fd3 for direct CLI callers); never parse stderr as protocol. Events include ready/request/barrier/turn-complete/protocol-error/exit and PID/nonce. `waitForEvent` uses bounded deadlines. `control('release',{name})` releases a barrier; `stop()` is idempotent. Temporary scenario files remain for evidence and are removed by the enclosing run root owner.

`mode: 'ignore-term'` ignores SIGTERM; `mode: 'descendant'` creates one detached descendant that also ignores SIGTERM. Every process has an independent mandatory deadline and exits if control disappears. Endpoint stop first requests clean shutdown then force-kills only nonce-registered PIDs whose recorded start time still matches. Ownership callback lets H01 add these to its stronger ledger. Windows Job Object/sandbox integration is not provided by this loopback helper and must not be advertised as verified Windows support.

`stderrBytes` emits up to 1MiB deterministic UTF-8 stderr for pressure tests; the direct launcher retains a 64KiB tail plus discard count. No log is printed to protocol stdout. No continuous/unbounded stderr source is enabled. Other output budgets and malicious peer protection remain H01 responsibilities.

Contract check: `LILKA_TEST_TIMEOUT_MS=30000 LILKA_TEST_MAX_RSS_MIB=768 LILKA_TEST_MAX_PROCESSES=12 bun test/scripts/run-bounded-command.mjs bun test test/harness/desktop/fixtures/acp/fixture.test.ts`.

`expectedUserMessage` validates the independent final `<messages>` JSON envelope: exactly one user message with exactly matching content. It does not match substrings in system/history. `expectedText` still validates the raw concatenated ACP prompt. `turnSelection:'prompt-matched'` is an explicit alternative for clients that recreate an ACP process/session every turn. The endpoint admits only the next globally scripted index across processes through the separate control channel. Call `assertScriptComplete()` and reject every protocol-error; a later successful retry must not hide an earlier rejected request. Default mode retains sequential per-session turns.

Rejected synthetic prompts emit a control-only `prompt-rejected` record with SHA-256, UTF-8 size, marker count and at most the last 4096 characters. This is for isolated synthetic traffic, never for production/customer prompts.

When contract tests themselves run inside H01, macOS can deny the nested `ps` inspection. Explicit `ownershipMode:'external-supervisor'` is allowed only with a harness run ID and delegates process proof to the outer H01 ledger; it never raw-signals an unverified PID. Normal app-provider endpoints keep `verified-pid` by default. OS supervisor integration runs separately in `tests/contracts/acp-isolation.test.ts` from the host orchestrator, without nesting a second OS sandbox from inside the first.
