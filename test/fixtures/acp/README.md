# Scripted ACP fixture (test-only)

`createAcpFixtureEndpoint` creates a private scenario file and loopback TCP control socket. Configure the real app ACP provider using returned absolute `command` and `args`; no replacement of renderer, backend or ACP adapter is required. `launchAcpFixture` is the direct stdio contract test convenience.

Scenario version 1 requires `id`, `watchdogMs` (100–60000, or higher with explicit `lifetimeProfile`) and explicit nonempty `turns`. Each turn accepts exact `expectedText` or `expectedUserMessage` and ordered steps: `text`, `reasoning`, `tool`, `tool-update`, `wait`, `barrier`, `mcp-call`, `human-question`, `prompt-error`. Missing/extra/unexpected prompts return JSON-RPC error, never an implicit successful model response.

Protocol stdout is JSON-RPC only. Recorder/control uses a separate nonce-bound loopback socket (or fd3 for direct CLI callers); never parse stderr as protocol. Events include `ready`, `request`, `barrier`, `turn-complete`, `protocol-error`, `exit` and PID/nonce. `waitForEvent` uses bounded deadlines. `control('release',{name})` releases a barrier; `stop()` is idempotent.

`mode: 'ignore-term'` ignores SIGTERM; `mode: 'descendant'` creates one detached descendant that also ignores SIGTERM. Every process has an independent mandatory deadline and exits if control disappears. Endpoint stop first requests clean shutdown then force-kills only nonce-registered PIDs whose recorded start time still matches.

`stderrBytes` emits up to 1MiB deterministic UTF-8 stderr for pressure tests; the direct launcher retains a 64KiB tail plus discard count. `stderrStream` streams bounded Unicode frames with awaited backpressure.

Contract suite: `bun run test:bounded -- bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/hardening/acp-fixture-contracts.integration.test.ts`.
