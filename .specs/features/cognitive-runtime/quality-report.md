# T6 — global quality check and regression audit

Status: COMPLETE. Final `bun run check` exited 0 after the ACP delayed-reuse correction and ConfigTab refactor (`check-final-quality.log`). Runtime policy, typecheck, Biome, Knip, dependency-cruiser and repository health all pass. No external credentials or benchmark were used. Advisory diagnostics remain explicitly audited: Biome 439 warnings / 65 infos; React 100, Nest 94 and Fallow 66.6.

## Confirmed defects reproduced and fixed

1. **Cloud writes bypassed paid capability revocation.** A member with `resources:write` could call `PushProjectFilesUseCase` after losing `cloud_sharing`. New regression test failed before the change (`cloud-entitlement-red.log`). Push now checks entitlement before file/audit writes, through Cloud-owned access contracts bound by `useExisting` to the current membership/billing providers. Read access remains available. The Cloud tests require no write side effects on rejection, retained reads, accepted/conflicted write results and existing provider identity; 22 tests pass (`cloud-final-tests.log`, `cloud-entitlement-green.log`).
2. **ACP conversation switches leaked warm sessions.** The old cleanup scheduled a release and the next effect canceled the shared timer. `useAcpWarmSession.dom.test.tsx` reproduced the missing release (`warm-session-before.log`: 2 pass / 1 fail). Independent review then reproduced an A→B→A reuse race while the reused response was delayed beyond 250 ms (`preflight-hook-red.log`). The final fix tracks the active acquisition scope and defers same-scope releases until completion, failure or unmount. Eight actual React hook tests against a fake transport pass, including delayed reuse, replacement ID, request failure and unmount with a late result (`warm-session-final.log`: 8 pass, 29 assertions).
3. **Quality ratchet rejected improvements.** A lower severity/dimension count was treated as a newly introduced Fallow key. The new ratchet consumes matching baseline occurrences once and accepts only same-function, equal/lower severity and a subset of exceeded dimensions. It still rejects new functions, duplicate occurrences, higher severity, new dimensions and lower scores. Red and green evidence: `ratchet-red.log`, `ratchet-final.log` (9 passing tests).

## Static quality work

- Corrected 46 existing Biome errors in 37 files, restricted to files diagnosed in the initial run. Exact list: `biome-fixed-files.txt`. No bulk whole-repository write.
- Knip discovers actual web-harness, website generated ledger, Playwright configurations and the new cognitive runtime smoke entry. Removed five dead History components/hooks and unused portable-owned-paths helper. `DEGRADED` retains wire-level enum compatibility via the existing enum-members exception list.
- Dependency-cruiser: ten cross-domain imports removed through a generic shared tool schema, shared vault port and local Cloud membership/entitlement/storage-ledger contracts. Runtime providers and identity are preserved, proven by three Nest binding tests.
- Removed internal unused exports and inactive DI registrations for Portable journal helpers and the Cloud sharing lifecycle policy. Direct policy/helper APIs and their tests remain intact.
- Updated PT/ES catalog parity/translations, including execution strategies and Guide fields. i18n suite passes without skips.
- A final new ConfigTab reset-effect complexity finding was removed through one local cohesive resetDecisionConfiguration helper. A mounted DOM test switches from S1/Jev authority to another Agent with S2Only/None defaults and requires zero autosaves; 5 tests / 33 assertions pass (`config-reset-tests.log`). This finding was not added to the baseline.
- `generate:ci` passed: 49 Lilka routers / 401 procedures and 11 API routers / 57 procedures; generated files remain unchanged.

## Audited baseline

`.specs/features/cognitive-runtime/quality-review.md` records 121 individually reviewed diagnostic entries. All but four were present in the captured initial checkout (including preserved preexisting modifications); the four reviewed new findings are the ProjectsModule `useExisting` analyzer false positive, two behavior-preserving cognitive helper extractions and the expanded fake decision fixture. No analyzer thresholds, guards or score floors were relaxed. The score floors remain React 100, Nest 94 and Fallow 66.1. Counter comparison proves exactly 121 reviewed additions, zero removed baseline entries and identical score floors. `unreviewed-quality-findings.json` is empty.

References now point to actual assertions and effects: Guide reload/delete persistence, current-project navigation, sidebar visibility/bounds, mounted ACP hook behavior, Cloud operation-specific outcomes, DTO roundtrip, portable importer/projector/reconciliation, worker answer/cancel and persisted runtime Jev orchestration. The ledger does not claim exhaustive coverage.

Offline audit: 52 isolated suites had 348 pass / 0 fail / 1 optional real-provider skip. That optional suite is not used as evidence; additional offline memory/i18n run had 20 pass / 0 skip. New audit/catalog/default-secret/portable-sync coverage had 9 passing tests, plus 3 binding tests. Parent's final global run is authoritative for total counts.

## Explicit future scope

Cloud sharing lifecycle/retention had no production event consumer before this task. Its inactive provider and unused ORM adapter were removed instead of pretending the policy was live. Policy timing tests remain, but scheduled/event-driven retention integration is future work; it is not a regression of an existing flow. Real Jev service validation remains outside this offline task.

## Ownership

Semantic T6 paths are listed in `quality-files.txt`. Formatting-only diagnosis files are listed in `biome-fixed-files.txt`; other agents subsequently edited some of those shared files. Do not overwrite or stage from the initial patch blindly. No commits were made by this agent.
