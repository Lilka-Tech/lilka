# Packaged quality runner

This slice exercises the current packaged app, real sidecar, two HTTP turns and two ACP turns through the UI, and reads the resulting SQLite **file** independently. External boundaries are scripted loopback/stdio fixtures. Existing local-account storage is the explicit identity seam; this does not validate cloud authentication. No generation/use-case/repository/reducer overrides are installed.

Run the contract tests with the bounded wrapper:

```sh
bun test/scripts/run-bounded-command.mjs bun test test/harness/desktop/tests/contracts/packaged-runner.test.ts
```

Before an app run, rebuild the current checkout. Capture `sourceFingerprint()` **before** the build, and after a successful build call `createBuildReceipt({ appPath, sourceBeforeBuild })`; save its JSON outside product configuration. The receipt fails if sources changed during the build. `verifyBuild` checks source, asar and bundled sidecar hashes. It does not prove every bundled native dependency against a supply-chain manifest. Never manufacture a receipt for the installed or stale application.

```sh
bun test/harness/desktop/runner/quality-smoke-cli.mjs /absolute/repo/dist-electron-out/mac-arm64/Lilka.app /absolute/build-receipt.json
```

The CLI uses H01's exclusive environment and inherited OS policy. macOS sandbox support must pass its negative tests; Linux/Windows currently stop as unsupported. Local platform calls receive explicit HTTP 503, not a fabricated cloud success. Updater attempts may be denied by policy: deny-egress enforcement is distinct from asserting zero attempted background requests. The app path must be readable under the H01 policy (a repo build, not `/Applications`). Fixtures are created after backend readiness to avoid consuming ACP setup deadlines while the app boots.

On macOS, inherited Seatbelt prevents Chromium from initializing its inner sandbox (`forbidden-sandbox-reinit`), so the default harness mode refuses this known combination before launch. There is **no automatic fallback**. For local functional diagnosis only, append the explicit `--outer-seatbelt-only` option: this passes `--no-sandbox` to this test app only after the required isolation proofs pass for the same run. The outer inherited deny-egress, private-file/write restrictions and supervisor remain active. No product/default/app-installed configuration changes. Reports record `chromiumInnerSandbox=false`, `productionFlagsEquivalent=false` and performance inconclusive. This mode cannot validate Chromium process segregation, production rendering/GPU or production-equivalent performance. Those gates require a VM/dedicated runner with network/filesystem isolation that permits normal Chromium sandboxing.

Fresh-data bootstrap also denies known real local-service ports (1234/1235/3000/3001/5173/11434) at the OS layer. The proof requires EPERM/EACCES for IPv4 and IPv6, and a live synthetic sentinel test verifies that no connection arrives. A source inventory rejects a new unreviewed local default before launch. Preseeded databases are refused in this initial safety profile: they require a reviewed endpoint manifest before support. This is **not a complete loopback endpoint allowlist**, nor proof that arbitrary host-local services are isolated. Fixtures, app backend and CDP currently use dynamic loopback ports; all public egress remains denied. `MAC_CHROMIUM_TMPDIR` keeps Chromium singleton sockets inside the private root, whose Unix sockets are allowed; external Unix sockets remain denied.

Outputs under the private run's `artifacts/` include quality results, monotonic phase stamps, bounded CPU-time/RSS samples, process cleanup ledger, fixture request/control records, and a failure screenshot when available. CDP's backend origin and PID must match the isolated endpoint file and ownership ledger. CPU time is cumulative per PID, 100% interpretation needs a time window. Summed RSS is only a safety guard, not exclusive RAM. Physical footprint, paint confirmation, energy, native permissions, long-agent workloads, cross-platform behavior and statistical packaged baselines are **not** validated by this smoke.

`quality-passed-performance-inconclusive` is deliberately distinct from performance acceptance. The single-run CLI can succeed for its quality coverage while performance remains inconclusive. The independent repeated-run evaluator accepts only compatible paired run arrays (at least ten) and frozen relative/absolute budgets, returning pass/fail/inconclusive from a seeded percentile-bootstrap interval. Compatibility/hardware/profile policy and creation of repeated reference datasets remain the caller's responsibility. It does not infer p95/p99 from ten samples or declare a busy host a clean performance baseline.

Timeout, process-count and summed-RSS safety limits cancel the scenario; supervisor cleanup confirms owned exit. Cleanup failure fails the job. Required fixture/protocol/build/setup failures remain visible. The runner never falls back to a real provider or an already-open application.


Additional functional checks are explicit: `--static-backgrounds` validates a legacy preset as static CSS and applies another preset through the settings UI, with zero catalog previews. `--team` validates one worker; `--parallel-team` requests four workers and refuses to release their completion barriers until all four are observed concurrently. These options use normal API seeding, actual SDK tools and independent SQLite message/receipt oracles. They do not validate arbitrary tool families, capacity limits, restart or cancellation of teams. Pass only the coverage actually observed in the report.

Run fixture/data regression files under the private OS policy with `bun test/harness/desktop/runner/run-isolated-tests.mjs`. Its explicit-file manifest excludes host orchestration contracts that must create their own isolated children; run `test/harness/desktop/contracts` and `test/harness/desktop/tests/contracts` separately. The runner enforces a 120-second deadline, 32 owned processes and a 2-GiB summed-RSS safety limit, preserves bounded output and records cleanup even after a failing test. DOM suites with module mocks should run in separate processes to avoid mock-module cache contamination.

`--editor-retention` opens a private file through the real UI after asserting Monaco has not mounted early. It waits for rendered file content, focuses NativeEditContext (or the legacy input), types a single undo group, hides/reopens the pane, and requires exact original content after undo with no disk write. It does not call editor model setters. Example expanded local functional run:

```sh
bun test/harness/desktop/runner/quality-smoke-cli.mjs /absolute/repo/dist-electron-out/mac-arm64/Lilka.app /absolute/candidate-build-receipt.json --outer-seatbelt-only --editor-retention --static-backgrounds --parallel-team
```

The four-worker oracle checks simultaneous barriers before releasing any worker, all six completed durable results, five receipts, exact prompt/result associations and generation identities. Workers execute inside the backend, not four independent OS processes. Browser transport close has a bounded 3-second deadline; its failure cannot skip supervisor cleanup. Partial setup failures preserve cleanup evidence. Resource factories that reject before returning ownership must clean their own partial allocations.

## Component and contract CI manifest

Run `bun --no-env-file test/harness/desktop/runner/run-ci-contracts.mjs` on macOS. `--list` lists groups; `--groups backend-data-context-export,frontend-performance` runs an explicit subset. Unknown/empty groups, missing/duplicate files, zero passing tests, missing Bun summaries, nonzero exits, failed cleanup and resource limits fail the run. A subset report names its selected groups and never claims full acceptance.

`test/harness/desktop/desktop-ci-manifest.json` inventories each required file exactly once. Every file runs in a separate process and fresh private environment. Most files inherit H01 Seatbelt isolation. The explicitly named host macOS contracts create their own isolation supervisors or require direct host process inspection; their report says `host-macos-contract-only`, with its reason, rather than claiming outer isolation. Production flag equivalence and packaged acceptance are separate gates.

The runner applies per-test/per-file/suite deadlines, process and aggregate RSS limits, bounded captured output, and owned-tree cleanup. Interrupt with SIGINT or SIGTERM for tracked cleanup. Each file preserves `ci-file.json` and `output.log`; the final path printed points to `desktop-ci-results.json`, including per-file artifact paths and failures. Unsupported platforms fail closed.

Dedicated quality campaigns (each command also executes basic HTTP/ACP quality):

```sh
bun --no-env-file test/harness/desktop/runner/quality-smoke-cli.mjs /absolute/Lilka.app /absolute/receipt.json --outer-seatbelt-only --workflow
bun --no-env-file test/harness/desktop/runner/quality-smoke-cli.mjs /absolute/Lilka.app /absolute/receipt.json --outer-seatbelt-only --router
bun --no-env-file test/harness/desktop/runner/quality-smoke-cli.mjs /absolute/Lilka.app /absolute/receipt.json --outer-seatbelt-only --crash-matrix
```

These three modes reject each other and every other campaign flag. Router sets the actual application provider admission cap to 1 before launch. Crash matrix requires the explicit outer Seatbelt mode and uses a 600-second safety deadline for its six literal SIGKILL/restart boundaries. Fixture/CLI contract tests do not prove packaged acceptance.

`--bounded-replay` is another dedicated campaign, with a 180-second deadline. It unloads the renderer while the live backend emits more than the bounded ring can retain, proves durable prefix pagination and real ring eviction, then requires a renderer HTTP replay response containing the evicted first prefix. The live UI must defer the large preview; SQLite must retain the exact final output and committed batch identities. Run it with the same app/receipt arguments and optional explicit `--outer-seatbelt-only`.
