# File View Modes Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/view-modes/design.md`
**Status**: Draft

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `test/TEST-RUNNER.md`, `package.json`, `biome.json`. Server tests mirror source under `test/unit/server/...`; shared helpers under `test/unit/shared/helpers`; client under `test/unit/client/lilka`. `bun:test`, `@/` alias.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Shared helper (classifier) | unit | All branches; every file-type category + edge (no ext) | `test/unit/shared/helpers/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Settings entity/DTO | unit | Update+response mapping incl. new fields | `test/unit/server/lilka/user-settings/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Migration seed (SQLite) | unit | Idempotency + column-added assertion | `test/unit/server/lilka/user-settings/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Client tree filter | unit | Preset→type mapping; filter hides non-matching; no move | `test/unit/client/lilka/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Entity (raw column only) | none | build gate only | - | `bun run typecheck && bun run lint` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `bun run test:bounded -- bun test test/unit/shared/helpers test/unit/server/lilka/user-settings` |
| Full | After client + settings tasks | `bun run test:bounded -- bun test test/unit/shared/helpers test/unit/server/lilka/user-settings test/unit/client/lilka` |
| Build | After entity/config-only tasks | `bun run typecheck && bun run lint` |

---

## Execution Plan

Phases are ordered and run sequentially. One edge per line.

### Phase 1: Classification & Persistence

```
T1 → T2
T2 → T3
```

### Phase 2: Client Filter

```
T3 → T4
T1 → T4
```

---

## Task Breakdown

### T1: Create FileTypeClassifier shared helper

**What**: Pure helper mapping a filename to a `FileTypeCategory` by explicit extension rules.
**Where**: `src/shared/helpers/file-type-classifier.helper.ts` + test
**Depends on**: None
**Reuses**: `src/shared/helpers` convention
**Requirement**: VIEW-01, VIEW-12

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `classify(name)` returns markdown/image/video/office/code/other by rule
- [x] `.md`→markdown; no-extension/unknown→other (VIEW-12)
- [x] Unit tests cover each category + no-extension edge
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/shared/helpers`
- [x] Test count: ≥6 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T2: Add fileViewPreset + fileViewTypes columns to UserSettingsEntity

**What**: Add the two persisted view-preference columns to the entity.
**Where**: `src/server/lilka/user-settings/domain/entities/user-settings.entity.ts` (modify)
**Depends on**: T1
**Reuses**: `FileTypeCategory` from T1
**Requirement**: VIEW-04

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `fileViewPreset` (default `finder`) and `fileViewTypes` columns added
- [x] Gate check passes: `bun run typecheck && bun run lint` (scoped to touched files; repo-wide gate has pre-existing unrelated cloud-sharing/harness failures from background CI)

**Tests**: none
**Gate**: build

---

### T3: Add DTO fields, mapper, and migration seed for view preference

**What**: Add fields to `UpdateUserSettingsSchema` + `UserSettingsResponseSchema` + `toUserSettingsResponse`, and a guarded migration seed registered in the schema-migration seed.
**Where**: `src/server/lilka/user-settings/inbound/dtos/user-settings.dto.ts`, `outbound/seed/*.seed.ts`, `outbound/seed/user-settings-schema-migration.seed.ts` (modify) + seed test
**Depends on**: T2
**Reuses**: `context-window-cap-migration.seed.ts` pattern; 4-step recipe
**Requirement**: VIEW-04, VIEW-05, VIEW-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Update + response schemas include the fields; mapper defaults applied
- [x] Migration seed idempotently adds columns; registered in schema-migration seed
- [x] Unit test asserts seed idempotency + persistence roundtrip via update use-case
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/lilka/user-settings`
- [x] Test count: ≥2 tests pass (no silent deletions)

**Tests**: unit
**Gate**: full

**Commit**: `feat(user-settings): persist file view preference`

---

### T4: Client tree type-filter + presets

**What**: Apply the type filter on the rendered tree using the persisted preference; map presets (ide=all, doc=markdown, finder=enxuto).
**Where**: `src/client/lilka` file tree renderer + test
**Depends on**: T3, T1
**Reuses**: `FileTypeClassifier` (T1), `codeHiddenFilePatterns` client pattern
**Requirement**: VIEW-01, VIEW-02, VIEW-03, VIEW-05, VIEW-06, VIEW-07, VIEW-08, VIEW-09, VIEW-10, VIEW-11

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Doc preset shows only `.md`; ide shows all (VIEW-02, VIEW-05, VIEW-06)
- [ ] Filter hides non-matching nodes without moving files (VIEW-03, VIEW-10)
- [ ] Empty-after-filter folders hidden (VIEW-11)
- [ ] Editing a visible file remains allowed; secrets never shown (VIEW-08, VIEW-09)
- [ ] Unit tests cover preset mapping, filter hide, and no-move assertions
- [ ] Gate check passes: `bun run test:bounded -- bun test test/unit/client/lilka`
- [ ] Test count: ≥5 tests pass (no silent deletions)

**Tests**: unit
**Gate**: full

**Commit**: `feat(client): filter file tree by view mode`

---

## Phase Execution Map

Visual summary (see Execution Plan above for the authoritative edge list):

```
Phase 1: T1 T2 T3
Phase 2: T4
```

Cross-phase dependencies: T4 needs T3 and T1. Execution is strictly sequential.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: classifier helper | 1 file | ✅ Granular |
| T2: entity columns | 1 file | ✅ Granular |
| T3: DTO + seed | dto + seed (cohesive: one field addition) | ⚠️ OK (cohesive 4-step recipe) |
| T4: client filter | 1 renderer + test | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (start) | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T2 | T2→T3 | ✅ Match |
| T4 | T3, T1 | T3→T4, T1→T4 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Shared helper | unit | unit | ✅ OK |
| T2 | Entity (raw column) | none | none | ✅ OK |
| T3 | DTO + seed | unit | unit | ✅ OK |
| T4 | Client filter | unit | unit | ✅ OK |
