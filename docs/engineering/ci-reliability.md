# CI reliability and cost

## Decided
- Keep GitHub Free and hosted validation runners; production VPS is deploy-only.
- Work in isolated branch codex/ci-reliability from 3fa70952e.
- Main publication must follow same-SHA validation. No product or marketplace launch policy changes.
- Preserve four shards, process isolation and crash-only retry.

## Evidence before implementation
- Last failed CI: 34844888313, SHA bcd9b59d80b679f93f3f0130aaa9ee945e95d17e, Bun 1.4.0.
- Quality passed, all four shards failed. Native tests repeated in every shard.
- September Actions usage queried on 2026-09-15: $7.078834011 gross, $0 net after discounts (organization-wide).
- Local Docker client is present but daemon was unavailable at initial inspection.

## Open
- Reproduce original failure on Linux; distinguish baseline from changed source.
- Complete suite and platform packaging validation.
- Establish measured coverage, mutation, quality and bundle baselines; never substitute fabricated measurements.
- Verify final hosted CI and deployment SHA; no production promotion until validation is green.

## Validation log
- Initial tooling tests (previous investigation): 18 passed on macOS/Bun 1.4.2.

## Implementation evidence
- Isolated Linux/Bun 1.4.0 reproduction: 12 pass / 10 fail in media tests without ffmpeg/pandoc. Installing pandoc produced 6/6 office tests green. A standalone original agents E2E passed (5 tests); the old hosted setup timeout is contention-sensitive, not a universally failing assertion.
- Clean current checkout initially failed imports: a referenced conversation migration was untracked in the original workspace. Copied that existing implementation unchanged into this branch.
- First full current macOS run: 952/1013 batches green, 61 failed. Subsequent corrections and revalidation are in progress.
- Real macOS build: renderer 857833 bytes, core 83092146, Copilot 275977741, largest installer 283694907. Unsigned local packaging; no signature claim.
- TypeScript mutation initial measurement: 280 mutants, completed in 2m42s; per-module floors recorded in mutation-baseline.json. Surviving mutants remain quality debt.
- Language-loading proposal rejected for current source: only one English catalog exists. Preserve synchronous offline fallback; measure viewer/runtime budgets instead.
- Quality baseline is measured from this clean checkout's analyzer reports. Full-suite green and final baseline review remain required before promotion.

## Stage 1 validation (2026-09-15)
- General isolated suite: 1009/1009 process batches passed on macOS/Bun 1.4.2, with no crash retry in this successful run. PostgreSQL and media are intentionally separate.
- Dedicated PostgreSQL 16: 10 tests passed, including HTTP authentication/tenant isolation, quota concurrency and migration rollback/reapply. The fixture now upgrades to the current schema after checking migration 1500.
- Real media tools: 22 tests passed with ffmpeg, Whisper and pandoc.
- Native runner: 6 Rust tests passed, including a pipe-capacity regression test for concurrent stdout/stderr draining.
- Rollback simulation on Linux passed for website and API. This uses controlled curl/docker fixtures, not production health failures.
- Native cache defect reproduced: Linux ELF was reused by macOS because the local cache keyed only source. Platform, architecture, Bun, Rust compiler, flags and build script now enter the fingerprint; copies use atomic rename.
- Native mutation baseline: Linux ARM64/Rust 1.98.1/cargo-mutants 25.3.1, 433 mutants in 3m39s: 206 caught, 213 missed, 14 unviable. Viable detection score 49.1647%; floor 49. Linux x64 hosted comparison remains open.
- Coverage baseline is measured Bun LCOV from the successful general suite. Line hits are unioned per source line. Bun emits aggregate FNF/FNH rather than function identities, so function coverage uses the maximum observed count per file (conservative across batches). This does not claim whole-program coverage.
- Production audit: 676 packages checked; no high/critical vulnerabilities (5 findings below the selected high threshold).
- New Work UI smoke verified code editing persisted on disk, message/response rendering and file attachment. Expanded UI still has a failing nested-file external update scenario and obsolete legacy Cowork panel tests; promotion stays blocked until the full UI job passes.
- Type and static cleanup includes existing broken contracts, safe formatting/import sorting, removing unused internal components/dependencies, and moving shared cron formatting out of a feature directory. No analyzer threshold was raised; the moved function retains its previous diagnostic baseline under its new path.

## Open validation before delivery
- Hosted Linux x64 suite and native metrics; Windows/macOS/Linux installer builds on the final commit.
- Windows/Linux measured bundle floors. Missing baselines deliberately fail the bundle gate while publishing the measurement report.
- Complete expanded UI, final packaged runtime smoke, security SBOM generation, final same-SHA CI and production promotion.
- Comparable runner consumption before/after. The workflow records job wall times; no savings percentage is claimed.
