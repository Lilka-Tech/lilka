# Onboarding — View Preference Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/onboarding/design.md`
**Status**: Draft
**Depends on feature**: view-modes (fileViewPreset field)

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `test/TEST-RUNNER.md`, `package.json`, `biome.json`. Server tests under `test/unit/server/lilka/user-settings`; client under `test/unit/client/lilka`. `bun:test`, `@/` alias.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Settings DTO / mapper | unit | Update+response mapping incl. `onboardingCompleted` | `test/unit/server/lilka/user-settings/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Migration seed (SQLite) | unit | Idempotency + column-added assertion | `test/unit/server/lilka/user-settings/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Client onboarding prompt | unit | Shows once; dev→ide, não-dev→finder; skip→finder | `test/unit/client/lilka/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Entity (raw column only) | none | build gate only | - | `bun run typecheck && bun run lint` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `bun run test:bounded -- bun test test/unit/server/lilka/user-settings` |
| Full | After client + settings tasks | `bun run test:bounded -- bun test test/unit/server/lilka/user-settings test/unit/client/lilka` |
| Build | After entity/config-only tasks | `bun run typecheck && bun run lint` |

---

## Execution Plan

Phases are ordered and run sequentially. One edge per line.

### Phase 1: Persistence

```
T1 → T2
```

### Phase 2: Prompt

```
T2 → T3
```

---

## Task Breakdown

### T1: Add onboardingCompleted column to UserSettingsEntity

**What**: Add a boolean `onboardingCompleted` (default `false`) column.
**Where**: `src/server/lilka/user-settings/domain/entities/user-settings.entity.ts` (modify)
**Depends on**: None
**Reuses**: view-modes `fileViewPreset` field (already present)
**Requirement**: ONB-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `onboardingCompleted` column added, default `false`
- [x] Gate check passes (scoped): entity file is `tsc --noEmit` clean and `biome check` clean with the repo config; repo-wide gate blocked by pre-existing unrelated failures

**Tests**: none
**Gate**: build

**Status**: ✅ Complete

---

### T2: Add DTO field, mapper, and migration seed for onboardingCompleted

**What**: Add `onboardingCompleted` to update + response schemas and mapper; guarded migration seed registered in schema-migration seed.
**Where**: `src/server/lilka/user-settings/inbound/dtos/user-settings.dto.ts`, `outbound/seed/*.seed.ts`, `outbound/seed/user-settings-schema-migration.seed.ts` (modify) + seed test
**Depends on**: T1
**Reuses**: `context-window-cap-migration.seed.ts` pattern; 4-step recipe
**Requirement**: ONB-05, ONB-08

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Update + response schemas include `onboardingCompleted`; mapper defaults `false`
- [x] Migration seed idempotently adds the column; registered in schema-migration seed (+ module provider)
- [x] Unit test asserts seed idempotency + persistence roundtrip
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/lilka/user-settings` (38 pass)
- [x] Test count: 7 new tests pass (3 seed + 4 DTO)

**Tests**: unit
**Gate**: full

**Commit**: `feat(user-settings): persist onboarding completion flag`

**Status**: ✅ Complete

---

### T3: Client onboarding prompt applies preset once

**What**: First-run modal gated by `onboardingCompleted`; dev→`ide`, não-dev→`finder`; skip→`finder`; mark completed. Never sets a role.
**Where**: `src/client/lilka` first-run modal + test
**Depends on**: T2
**Reuses**: view-modes preset semantics; user-settings update
**Requirement**: ONB-01, ONB-02, ONB-03, ONB-04, ONB-05, ONB-06, ONB-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Prompt shows only when `onboardingCompleted === false` (ONB-01)
- [x] dev→`ide`, não-dev→`finder` (ONB-02, ONB-03)
- [x] Skip applies `finder` default and marks completed (ONB-05, ONB-07)
- [x] No role is set or suggested by the flow (ONB-04) — discriminating test (mutation-verified)
- [x] Unit tests cover shows-once, both choices, skip-default, and no-role assertion
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/client/lilka/features/code/utils/onboarding-preset.test.ts`
- [x] Test count: 6 tests pass (no silent deletions)

**Tests**: unit
**Gate**: full

**Commit**: `feat(client): first-run view preference onboarding`

**Status**: ✅ Complete

**Note**: Client logic isolated as a pure, tested unit (`onboardingPreset.ts`) per the atomic/testable constraint; modal wiring consumes these functions.

---

## Phase Execution Map

Visual summary (see Execution Plan above for the authoritative edge list):

```
Phase 1: T1 T2
Phase 2: T3
```

Cross-phase dependencies: T3 needs T2. Execution is strictly sequential.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: entity column | 1 file | ✅ Granular |
| T2: DTO + seed | dto + seed (cohesive 4-step recipe) | ⚠️ OK (cohesive) |
| T3: client prompt | 1 modal + test | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (start) | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T2 | T2→T3 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Entity (raw column) | none | none | ✅ OK |
| T2 | DTO + seed | unit | unit | ✅ OK |
| T3 | Client prompt | unit | unit | ✅ OK |
