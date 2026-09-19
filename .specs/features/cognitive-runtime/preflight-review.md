# Preflight hardening review

Compared `475ce663b` to `85326de216de5c05ecdf50f3cd7308ffd6634632` plus the working diff. Read CRP-23–27 and `regressions.md`. Scope: AiAdapter/AiStreamMapper/cognitive-execution-model, memory candidates, cloud push contracts, ACP warm-session hook and Rust/Node database environment. No intentional source edits or Git mutations; the accidental runner described below may have regenerated test artifacts. This is not the final SDD verifier.

## Finding — RESOLVED

**P2 — Delayed cleanup could terminate a session being reacquired by the active conversation.**

- Original location before the fix: `src/client/lilka/hooks/useAcpWarmSession.ts:143–147` (result accepted at `108–111`).
- Reproduction: A is ready with `session-1`; switch to B, then back to A before the 250 ms cleanup deadline. The server selects existing `session-1`, but hold that response in transit until after the deadline. While it is pending, `warmSessionIdRef.current` is null, so the cleanup releases `session-1`. The response subsequently sets the already-released ID to `ready`.
- This matches backend reuse in `src/server/lilka/messages/domain/services/acp-warm-session.service.ts:89–98`. Native option changes then target a missing session; the next message falls back to a new ephemeral process (`generate-conversation-stream.use-case.ts:425–434`). The hook only detects the missing ID at the next 30-second heartbeat.
- Original evidence: identical isolated DOM repro **passed against baseline** (1 pass) and **failed against the pre-fix working tree** (1 fail). Files: `warm-session-review.dom.test.tsx`, `warm-session-baseline.dom.test.tsx`, `preflight-hook-red.log`, `preflight-hook-baseline.log`, all beside this report. Run from this directory: `/opt/homebrew/bin/bun test ./warm-session-review.dom.test.tsx --test-name-pattern 'review:'`.
- Original missing case: the initial REG-015 test resolved the reused session before cleanup. Preserve each abandoned scope's independent cleanup, while deferring release for a scope currently being reacquired until its pending result is reconciled; also cover failure/unmount during reacquisition.

### Independent resolution check

The current hook tracks both the pending scope and its accepted session ID. Cleanup defers a session belonging to the scope being reacquired, then reconciles it after ensure succeeds, fails, or the owner unmounts; releases for other scopes remain independent.

Updated a temporary copy of the hook from the current source and reran only the original A→B→A repro from `/tmp/lilka-global-checks`, with a relative test path: `/opt/homebrew/bin/bun test ./warm-session-fixed.dom.test.tsx --test-name-pattern 'review:'`. **1 pass, 0 fail, 3 assertions**, 701 ms; `preflight-hook-fixed.log` preserves the output. No remaining issue reproduced.

Read-only review of the new repository DOM cases confirms explicit coverage for a different replacement ID (old released, new retained), failure (error state and old release), and unmount before ensure completes (deferred old release plus later stale-result release). These additional cases were inspected, not rerun by this reviewer. No global/benchmark runner, production edit or Git mutation occurred during this resolution check. Final SDD verification remains separate.

No additional P0/P1/P2 confirmed in the other requested boundaries. Static inspection confirms caller controls are excluded from cognitive first-step relaxation, provider-facing fallback schemas refresh from the live ToolSet, cloud contracts alias exported implementation providers, and both runners remove DATABASE_URL only from non-Postgres children.

## Execution boundary

An initial attempt to run the isolated absolute-path repro with `--tsconfig-override` from repo cwd hit Bun 1.4.2 `directory mismatch` and unexpectedly invoked package `test`/run-full-suite. Interrupted as soon as detected; ps then showed no child run-full-suite/native-test-runner process. That accidental run is not a gate. Its log was overwritten by the isolated red repro, so absence of benchmark execution in that incidental run cannot be fully evidenced. The retained green/red reproductions ran from /tmp with relative test paths and mocked services; no Jev/API credentials were used.

Incident command: `bun --tsconfig-override ./tsconfig.json --config=src/infrastructure/repo/bunfig.toml test /tmp/lilka-global-checks/warm-session-review.dom.test.tsx --test-name-pattern 'review:' > /tmp/lilka-global-checks/preflight-hook-red.log 2>&1` from repository cwd. First tool yield was at 10.0018 seconds (session 40287); next call read the log tail, and the following call interrupted with Ctrl-C (exit 130). Exact start-to-interrupt elapsed is unavailable. Last observed batch: `test/e2e/lilka/skills.e2e.test.ts`, after server-workflows E2E passed at log timestamps 09:40:36.028–09:40:36.057.
