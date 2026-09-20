# Test runtime isolation

PASS for implementation gates: 12 tests across four suites, 63 assertions; global `bun run check` exits 0. Browser concurrency validation is owned by the Cursor/Kiro agent and is not yet counted here.

The independent verifier reproduced the previous fixture overwriting and then removing a synthetic caller bridge: `/tmp/lilka-final-verifier/harness-isolation-before.log` reported `callerBridgePreservedDuring:false`, `callerBridgePreservedAfter:false`, and `callerBridgeExistsAfter:false`. Only a temporary synthetic profile was used by that reproduction. This worker did not read, print, modify, or remove the operational credential file.

The persisted conversation fixture now overrides only the desktop capture credential lifecycle and process heartbeat service. Those peripheral host files are not part of the tested conversation/decision behavior. Real Agent configuration, SQLite message lifecycle, SDK/Jev HTTP requests and tool effects remain active. The fixture never changes the caller's process environment. The new integration test proves the bridge and heartbeat sentinels survive bootstrap, real System 1 First tool execution, teardown, and failure after bootstrap.

The common bounded wrapper now creates private writable runtime state for Bun test children. Both the Rust manifest runner and the JavaScript fallback already invoke that wrapper, so one repair covers both without changing their database-tier logic. Generic bounded commands, builds, typecheck, cargo and explicit smoke environments remain unchanged. Writable data, memory user/project stores and heartbeat paths are private per child; the installed ai-memory executable root remains available for real native opt-ins. This does not introduce a fallback or suppress a native test. Direct ad hoc `bun test` outside the wrapper is not globally intercepted; the cognitive fixture is independently isolated for that usage.

Chat, Agency, Code and ACP UI servers use a fresh data directory and Vite cache each. Nest setup is dynamically imported after environment isolation in the three backend servers. Exit/signal cleanup removes only that process's temporary directory. This addresses the independently reproduced shared Vite cache `504 Outdated Optimize Dep` collision when ACP and Code started concurrently. Browser proof belongs to the UI retest report.

## Gates

- `bun test/scripts/run-bounded-command.mjs bun --config=src/infrastructure/repo/bunfig.toml test ./test/unit/scripts/test-runtime-isolation.test.ts ./test/unit/scripts/run-bounded-command.test.ts ./test/unit/scripts/test-worker-environment.test.ts ./test/integration/server/lilka/persisted-runtime-isolation.integration.test.ts`: 12 pass, 0 fail, 63 assertions. Log: `/tmp/lilka-global-checks/isolation-final.log`.
- The same four suites also passed without the wrapper, proving the fixture's own isolation independently of child environment setup. Log: `/tmp/lilka-global-checks/isolation-first.log`.
- `bun run check`: EXIT 0, scores 100/94/66.6; existing advisory diagnostics remain unchanged. Log: `/tmp/lilka-global-checks/isolation-check.log`.
- Biome check with `src/infrastructure/repo/biome.json` and `git diff --check`: PASS.

## Evidence and necessity

All new assertions map to CRP-25 / T10 isolation; no product implementation was changed.

| Criterion | Assertion evidence | Expected outcome |
| --- | --- | --- |
| Preserve caller bridge and heartbeat | `test/integration/server/lilka/persisted-runtime-isolation.integration.test.ts:28` and `:29` | Exact synthetic bytes remain unchanged |
| Preserve caller environment | Same file `:30` and `:31` | Caller data and heartbeat values remain unchanged |
| Preserve real runtime behavior during isolation | Same file `:51` | Actual recorded effect equals `{ enabled: true, count: 2 }` |
| Fail-safe initialization teardown | Same file `:64` and `:65` | Expected failure rejects; sentinels and caller environment remain intact |
| Separate simultaneous server state/cache | `test/unit/scripts/test-runtime-isolation.test.ts:19`–`:24` | Distinct directory/cache; private writable roots |
| Preserve installed native capabilities | Same file `:25` | Explicit installed runtime root is retained |
| Parent configuration immutability | Same file `:26` | Input environment object remains unchanged |
| Nested wrapper isolation and cleanup | Same file `:65`–`:72` | Real child test passes, sentinel unchanged, parent unchanged, private output removed |
| Generic command compatibility | Same file `:87` and `:88` | Existing explicit smoke data path remains visible |

The original watchdog and database-tier test suites remain intact and pass. No assertion was weakened or skipped. File inventory: `/tmp/lilka-global-checks/isolation-files.txt`. No commit was created by this worker.
