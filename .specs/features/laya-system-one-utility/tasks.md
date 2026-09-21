# Laya System One Utility Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill and its Execute flow, including one atomic commit per task and an independent verifier after the last task.

**Design**: `.specs/features/laya-system-one-utility/design.md`
**Status**: In Progress

## Test Coverage Matrix

| Requirement | Test level | Planned evidence |
| ----------- | ---------- | ---------------- |
| LAYU-01..03 | Real-checkpoint qualification | Six-domain corpus, metrics, safety verdict |
| LAYU-04..05 | Unit + qualification | Wire payload and unknown/duplicate candidates |
| LAYU-06..09 | Unit + integration | Closed arguments, open fallback, stale/authorized effects |
| LAYU-10 | Integration + trace | Shadow prediction recorded without materialization |

## Gate Check Commands

- **quick**: focused Bun/Python tests for changed components
- **benchmark**: real-checkpoint qualification runner against loopback sidecar
- **full**: `bun run typecheck` plus cognitive-runtime suites and deterministic spec validators
- **browser**: Playwright CLI conversation smoke plus SQLite trace evidence

## Execution Plan

Phases run sequentially.

```mermaid
flowchart LR
  T1 --> T2 --> T3 --> T4 --> T5 --> T6
```

### Phase 1: Evidence foundation

`T1 → T2`

### Phase 2: Runtime safety and authority

`T3 → T4 → T5`

### Phase 3: Product validation

`T6`

## Task Breakdown

### T1: Establish real-checkpoint baseline

**Status**: Done

**What**: Add a versioned corpus covering all six decision domains and a runner that records accuracy, coverage, confidence, latency, and safety.
**Where**: `scripts/laya-system-one/`, `test/fixtures/cognitive-runtime/`
**Depends on**: None
**Reuses**: Local sidecar HTTP contract
**Requirement**: LAYU-01, LAYU-02, LAYU-03
**Tools**: local filesystem and real loopback runtime; Skill: `tlc-spec-driven`
**Done when**: report contains at least 18 expected decisions, every domain, and an explicit authority verdict.
**Tests**: runner schema/unit tests plus root and typed-decisions baseline execution.
**Gate**: benchmark

### T2: Preserve candidate semantics

**Status**: Pending

**What**: Send runtime-owned IDs with meaningful descriptions and preserve duplicate-label distinctions.
**Where**: System One adapter and candidate builder
**Depends on**: T1
**Reuses**: Existing candidate metadata and validation
**Requirement**: LAYU-04, LAYU-05
**Tools**: local filesystem; Skill: `tlc-spec-driven`
**Done when**: wire assertions pass and benchmark accuracy does not regress.
**Tests**: wire payload, unknown candidate, duplicate-label, corpus delta.
**Gate**: quick + benchmark

### T3: Make local inference production-safe

**Status**: Pending

**What**: Serialize MLX inference, report checkpoint identity, and distinguish Laya timeout/HTTP failures from Jev failures.
**Where**: `scripts/laya-system-one/server.py`, System One adapter
**Depends on**: T2
**Reuses**: Existing abort/fallback contract
**Requirement**: LAYU-03, LAYU-09
**Tools**: local filesystem and loopback runtime; Skill: `tlc-spec-driven`
**Done when**: no cross-request leakage and fallback tests pass.
**Tests**: concurrency, timeout/unavailability, health metadata.
**Gate**: quick

### T4: Qualify closed-domain authority

**Status**: Pending

**What**: Use the typed-decisions checkpoint and derive explicit per-domain authority recommendations from the measured corpus.
**Where**: model seed, qualification report, cognitive policy
**Depends on**: T3
**Reuses**: Per-domain decision policy thresholds
**Requirement**: LAYU-01, LAYU-02, LAYU-03, LAYU-08, LAYU-10
**Tools**: local filesystem and real checkpoint; Skill: `tlc-spec-driven`
**Done when**: qualified domains reach `>=0.70` accuracy with zero safety violations; failed domains stay fallback/shadow only.
**Tests**: real corpus and qualified/unqualified policy tests.
**Gate**: benchmark + quick

### T5: Complete closed flows and preserve open fallback

**Status**: Pending

**What**: Validate closed tool arguments and ensure open arguments escalate or fail explicitly without executing the tool.
**Where**: turn coordinator, validation, integration tests
**Depends on**: T4
**Reuses**: Argument classification and fallback policy
**Requirement**: LAYU-06, LAYU-07, LAYU-08, LAYU-09
**Tools**: local filesystem; Skill: `tlc-spec-driven`
**Done when**: both flows persist expected traces and no invalid tool effect occurs.
**Tests**: closed-tool success and open-argument fallback integration.
**Gate**: quick + full

### T6: Browser and operational validation

**Status**: Pending

**What**: Document the qualified setup, run browser flows, and persist trace/report evidence.
**Where**: local Laya docs, validation artifacts
**Depends on**: T5
**Reuses**: Existing browser and trace surfaces
**Requirement**: LAYU-01, LAYU-02, LAYU-03, LAYU-04, LAYU-05, LAYU-06, LAYU-07, LAYU-08, LAYU-09, LAYU-10
**Tools**: Playwright CLI and SQLite read-only inspection; Skills: `playwright`, `tlc-spec-driven`
**Done when**: browser success/fallback evidence exists and independent verifier passes.
**Tests**: Playwright smoke, full focused suite, typecheck, spec/task/state validators.
**Gate**: browser + full
