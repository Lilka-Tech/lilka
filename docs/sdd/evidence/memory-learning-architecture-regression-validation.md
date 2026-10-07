# Memory learning architecture regression validation — 2026-10-05

Work stayed in the current `feature/action-surface` workspace. No commits, branches, model calls, or runtime configuration changes were made by this validation work.

## Observed failures and fixes

Initial dependency-cruiser output reported 26 errors. Domain code imported outbound bootstrap constants and a frontmatter adapter; notification ownership depended on the memory module; the Action Surface registry had a static initialization cycle. Some other reported cycles contained only type/lazy import back-edges even though the existing rule comment explicitly excluded those cycles.

- Moved stable context-compressor and system-agency constants to shared constants. Seeds re-export the same values. Hook defaults now live in a domain service; the legacy bootstrap entry re-exports the same provider class.
- Moved private account identity resolution to a shared helper while retaining the memory-module re-export.
- Extracted pure skill frontmatter parsing into the skill domain; the adapter delegates to it and package validation no longer creates an outbound adapter with a fake logger.
- Renamed the domain capability-context formatter module to `capability-context.ts` and updated its callers, retaining the existing tests and behavior.
- Extracted the Action Provider registry core to a leaf module, breaking the actual static registry cycle. Moved ACP orchestration type contracts to the domain, retaining an outbound type re-export for existing callers.
- Made the cycle rule implement its existing documented policy through dependency-type matching: a forbidden module-loading cycle must contain no type-only or lazy dynamic-import edge. No module-path exemption was added; runtime cycles remain checked.

The frozen v9 curator prompt could not be relocated without changing its committed hash. Its original file remains byte-for-byte intact. The shared prompt copy has the same exported version and prompt, explicitly verified by regression assertions alongside all eight frozen-source hashes.

Initial Knip reported six unused files and two enum members. Actual CLI/config entry points are now registered: Playwright UI config, cognitive smoke, and the copied no-quota ACP agent. The dormant `MISSING`/`STOPPED` status members remain public schema values and are listed with the other reserved runtime states rather than removed from the contract. Unreferenced obsolete helpers `prepare-operational-forgetting.ts`, `project-memory-text-bridge.ts`, and `action-surface-sandbox-subprocess.runner.ts` were removed after source/test/script/document reference checks and root review. The historical sharing report now explains the text bridge removal and native projection replacement.

## Verification

| Check | Result |
|---|---|
| Dependency cruiser, final | Pass: zero dependency violations, 2,800 modules / 11,514 dependencies |
| Knip, final | Pass: zero reported issues, exit 0 |
| TypeScript noEmit | Pass, exit 0 |
| Focused formatter/parser/registry/defaults Biome | Pass, exit 0; inherited non-null warning in the moved hook implementation remains a warning |
| Frozen acceptance and shared curator identity | 21 tests / 147 assertions pass, reported by automated-regression subagent |
| Affected architecture regression sweep | 141 files: 653 tests / 2,328 assertions pass; one existing packaged-environment conditional skip, reported by automated-regression subagent |
| Memory/learning backend final sweep | 55 files: 397 tests / 1,622 assertions pass; one platform conditional skip, reported by automated-regression subagent |

Commands: `bunx depcruise src --config src/infrastructure/repo/dependency-cruiser.cjs`, `bunx knip --config src/infrastructure/repo/knip.json`, `bun run typecheck`. Logs were captured in `/tmp/lilka-memory-depcruise-final.log`, `/tmp/lilka-memory-knip-final.log`, and `/tmp/lilka-memory-architecture-typecheck.log`. The comprehensive suite and UI proof are maintained by their owning validators; these architecture results do not imply unrun platform checks.

## Global lint follow-up

The comprehensive Biome report exposed formatting/import-order errors outside the initial architecture diff. A safe `biome check --write` was run on 58 explicitly listed server source files from that error report, excluding every file in the frozen fixture manifest, all client files, tests owned by their validator, and raw evidence JSON. It corrected 31 files and exited 0. No unsafe suggested fix was applied. Remaining source warnings (43 warnings and one informational diagnostic in that invocation) were reported without changing behavior to satisfy a stylistic suggestion.

After those formatting/import-order changes, `typecheck`, Knip, dependency-cruiser, and `git diff --check` passed again. Dependency-cruiser retained zero violations across 2,800 modules / 11,514 dependencies. Logs: `/tmp/lilka-memory-architecture-global-source-format.log`, `/tmp/lilka-memory-architecture-typecheck-post-lint.log`, `/tmp/lilka-memory-architecture-depcruise-post-lint.log`, `/tmp/lilka-memory-architecture-knip-post-lint.log`. Client hook dependency diagnostics were handed to the UI owner with exact locations; this source check does not claim the global lint gate before that owner finishes.

## Repository health ratchet follow-up

The full repository gate initially failed at Fallow score 66.2 versus the existing 67.1 baseline. Investigation showed eight cyclic implementation-import routes between memory curation, learning, proposal creation and proposal application. Introduced explicit `ImprovementProposalCreator` and `LearningSignalExecutor` ports with stable tokens and `useExisting` aliases. Consumers retain the same existing implementation and policy, but no longer import it to dispatch a different stage. Both ports are exported by ImprovementsModule. Direct service construction and method contracts are preserved. Strict fake-container token comparisons in two integration tests were updated to the actual production tokens; behavior assertions were unchanged.

This removed eight reported cycles (42 → 34) and improved Fallow score to **67.1**, meeting the unchanged score baseline. The production v9 evaluator and all eight frozen acceptance source files remain intact. Proposal/learning integration regression: **42 tests / 456 assertions pass** across ten files, including real no-quota evaluation/activation, compensation, shared feedback, and durable Hook turn reload.

The next ratchet condition still identifies **354 unmatched diagnostics** against the repository's older baseline: 36 client, 144 other-server, 150 memory/improvements/skills, 24 test diagnostics. These are recorded explicitly in `memory-learning-quality-ratchet-gap.json`, rather than hidden or appended to the baseline. Four new Nest error diagnostics flag stateless helper construction (AgencyGraphTopologyService in three services and PortableRootResolver in projection); other findings include complexity, service/repository boundaries, async-without-await and informational diagnostics. These findings require broader maintainability work; functional test success does not clear them.

Six unmatched diagnostics fall in the frozen-source manifest, including acceptance-grader complexity, fixture-builder complexity, and the separately upgraded evaluator. The baseline contains no finding entries for any of the nine frozen manifest paths, so this difference is a baseline predating these feature files, not an acceptance-corpus change during this validation. The Fallow command uses **static estimated coverage**, uniformly across the project. It receives no `--coverage` argument; current test coverage files are therefore not imported into this health score. No missing coverage-path mapping was found or used as a workaround.

No quality baseline, health threshold, analyzer scope, or suppression was changed to close the ratchet. The remaining global quality gate is reported explicitly until its unmatched findings are resolved or the user authorizes a separate reviewed baseline decision.

The final direct `check-repo-health.ts` run confirmed React 100, NestJS 94, and Fallow 67.1, then failed specifically at `New quality violations` (ratchet line 89), not the score comparison (line 67). Exact diagnostic counts use the same multiset matching as the ratchet, including repeated anonymous-function findings.

The manifest boundary is precise: of its six unmatched findings, two belong to strictly preserved acceptance-fixture/grader sources and four to the executor source separately authorized for upgrade. Therefore the executor can be refactored under its existing upgrade scope, while fixture/grader changes would conflict with the explicit frozen acceptance evidence. The four stateless-helper Nest findings were left visible after review rather than suppressed or introducing constructor changes solely to affect an analyzer result. After the final two-port changes, TypeScript, Dependency Cruiser and diff checks passed again (2,802 modules / 11,518 dependencies). A concurrent UI-validator fixture addition surfaced one new Knip external-entry finding (`test/e2e/lilka/hooks/hook-ui-fixture.ts`); its owner was notified to register the actual CLI fixture before the final combined gate. The previous proposal-port Knip check had passed before this fixture existed. The comprehensive regression and restarted UI fixture proof are owned by the respective validators.
