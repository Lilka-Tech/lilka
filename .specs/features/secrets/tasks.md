# Project Secrets (Pro) Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/secrets/design.md`
**Status**: Draft
**Depends on feature**: roles-permissions (ProjectAccessPolicy, ProjectMembershipService)

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `test/TEST-RUNNER.md`, `package.json` scripts, `biome.json`. Tests mirror the source tree under `test/unit/server/...` with `.test.ts` suffix, `bun:test`, `@/` alias. Samples: `test/unit/server/api/cloud/**`, `test/unit/server/api/billing/**`.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain service / policy | unit | All branches; 1:1 to spec ACs; every listed edge case | `test/unit/server/api/projects/**/*.test.ts`, `test/unit/server/lilka/secrets/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Router (inbound) | unit | Each procedure: happy + denied + not-gated | `test/unit/server/api/projects/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Entity / metadata | none | build gate only | - | `bun run typecheck && bun run lint` |
| Migration seed (SQLite) | unit | Idempotency + column-added assertion | `test/unit/server/lilka/secrets/*.test.ts` | `bun run test:bounded -- bun test <path>` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `bun run test:bounded -- bun test test/unit/server/api/projects test/unit/server/lilka/secrets` |
| Full | After router/service tasks | `bun run test:bounded -- bun test test/unit/server/api/projects test/unit/server/lilka/secrets` |
| Build | After entity/config-only tasks | `bun run typecheck && bun run lint` |

---

## Execution Plan

Phases are ordered and run sequentially. Arrows list every dependency edge, one per line.

### Phase 1: Cloud Vault & Gating

```
T1 → T2
T2 → T3
T3 → T4
```

### Phase 2: Cloud Secret API

```
T4 → T5
T5 → T6
```

### Phase 3: Local Cache & Runtime

```
T6 → T7
T7 → T8
T8 → T9
```

---

## Task Breakdown

### T1: Add project_secrets capability to EntitlementPolicy

**What**: Extend `PaidCapability` union with `'project_secrets'`.
**Where**: `src/server/api/billing/domain/services/entitlement.policy.ts` (modify) + its test
**Depends on**: None
**Reuses**: existing `EntitlementPolicy.require`
**Requirement**: SEC-01, SEC-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `'project_secrets'` added to `PaidCapability`
- [x] Unit test asserts `require(tenantId, 'project_secrets')` throws without capability and passes with it
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/billing`
- [x] Test count: ≥2 tests pass (no silent deletions) — 3 tests pass

**Tests**: unit
**Gate**: quick

---

### T2: Add project_secrets to the Pro plan seed capabilities

**What**: Include `'project_secrets'` in the Pro plan `capabilities` JSON.
**Where**: billing plan seed/data (e.g. `src/server/api/billing/outbound/**` plan seed)
**Depends on**: T1
**Reuses**: `BillingPlanEntity.capabilities` (simple-json)
**Requirement**: SEC-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Pro plan lists `project_secrets` in capabilities
- [x] Unit test asserts the Pro plan grants `project_secrets`
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/billing`
- [x] Test count: ≥1 test passes (no silent deletions) — 2 tests pass

**Tests**: unit
**Gate**: quick

---

### T3: Create ProjectSecretMetadataEntity

**What**: Define the cloud metadata entity (`api_project_secret_metadata`) with unique `[projectId, name]`.
**Where**: `src/server/api/projects/domain/entities/project-secret-metadata.entity.ts`
**Depends on**: T2
**Reuses**: `SecretMetadataEntity` pattern (`api/cloud`)
**Requirement**: SEC-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Entity defined with `projectId, name, vaultRef, version, status`
- [x] No value column exists (vaultRef only)
- [x] Gate check passes: `bun run typecheck && bun run lint` (new file clean; pre-existing repo-wide lint/type noise in unrelated dirty files)

**Tests**: none
**Gate**: build

---

### T4: Create ProjectSecretService

**What**: Orchestrate metadata + `SecretVaultPort` for create/get/list/revoke/download; emit audit on reveal.
**Where**: `src/server/api/projects/domain/services/project-secret.service.ts` + its test
**Depends on**: T3
**Reuses**: `SecretVaultPort`, `SecretManagementService` shape, `TenantAuditEventEntity` pattern
**Requirement**: SEC-01, SEC-02, SEC-04, SEC-05, SEC-14

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `create/list/reveal/revoke/download` implemented against the vault
- [x] Reveal writes an audit event (actor, secret, timestamp)
- [x] Revoke deletes vault ref + marks metadata revoked
- [x] Vault-unavailable read path handled without leaking (SEC-14)
- [x] Unit tests cover happy + revoke + reveal-audit + vault-unavailable branches
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥5 tests pass (no silent deletions) — 6 tests pass

**Tests**: unit
**Gate**: full

**Commit**: `feat(projects): add project secret service over cloud vault`

---

### T5: Create ProjectSecretRouter with authorization + gating

**What**: tRPC router exposing create/list/reveal/revoke; each procedure calls `entitlements.require(...,'project_secrets')` then `membership.require(...,'secrets:*')`.
**Where**: `src/server/api/projects/inbound/routers/project-secret.router.ts` + its test
**Depends on**: T4
**Reuses**: `ProjectMembershipService`, `EntitlementPolicy`, router convention
**Requirement**: SEC-01, SEC-03, SEC-05, SEC-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Non-Manager denied on every procedure (no plaintext returned) (SEC-05)
- [x] Non-Pro tenant blocked from create/edit/revoke; read-only preserved (SEC-10)
- [x] Reveal returns value only for authorized Manager
- [x] Router test asserts denied + not-gated paths
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥4 tests pass (no silent deletions) — 6 tests pass

**Tests**: unit
**Gate**: full

**Commit**: `feat(projects): expose gated project secret router`

---

### T6: Wire ProjectSecretRouter/Service into module

**What**: Register the new entity, service, and router in `ProjectsModule`; regenerate tRPC.
**Where**: `src/server/api/projects/projects.module.ts` (modify), `src/client/lilka/trpc` (generated)
**Depends on**: T5
**Reuses**: existing module providers array
**Requirement**: SEC-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Module compiles with new providers wired
- [x] tRPC artifacts regenerated (`bun run generate`) and committed (api.ts; lilka server.ts left untouched as it only reflects pre-existing unrelated dirty DTOs)
- [x] Gate check passes: `bun run typecheck && bun run lint` (module clean; only pre-existing unrelated repo noise remains)

**Tests**: none
**Gate**: build

**Commit**: `feat(projects): wire project secret module`

---

### T7: Create LocalSecretCache with SQLite table + migration seed

**What**: Local desktop cache entity + migration seed (`lilka_schema_migration` guarded ALTER/CREATE).
**Where**: `src/server/lilka/secrets/` (new module) entity + `outbound/seed/*.seed.ts` + seed test
**Depends on**: T6
**Reuses**: `context-window-cap-migration.seed.ts` seed pattern
**Requirement**: SEC-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Cache entity + table created via idempotent seed
- [x] Unit test asserts seed idempotency + table presence
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/lilka/secrets`
- [x] Test count: ≥2 tests pass (no silent deletions) — 2 tests pass

**Tests**: unit
**Gate**: full

**Commit**: `feat(secrets): add local secret cache table`

---

### T8: Add safeStorage encryption for the local cache

**What**: Encrypt/decrypt cached values via Electron `safeStorage`; refuse plaintext fallback if unavailable.
**Where**: `src/server/lilka/secrets/domain/services/local-secret-cache.service.ts` + Electron main bridge + test
**Depends on**: T7
**Reuses**: Electron `safeStorage` API
**Requirement**: SEC-07, SEC-15

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `store` encrypts via `safeStorage.encryptString`; `read` decrypts
- [x] If `safeStorage` unavailable, refuses to cache (no plaintext) (SEC-15)
- [x] Unit tests cover encrypt/decrypt roundtrip + unavailable branch (safeStorage mocked)
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/lilka/secrets`
- [x] Test count: ≥3 tests pass (no silent deletions) — 4 tests pass

**Tests**: unit
**Gate**: full

**Commit**: `feat(secrets): encrypt local secret cache via safeStorage`

---

### T9: LinkVerificationService + download flow

**What**: Verify project link (id from `.agents`) → membership + plan before downloading and caching; evict on demotion/downgrade/revoke.
**Where**: `src/server/lilka/secrets/domain/services/link-verification.service.ts` + test
**Depends on**: T8
**Reuses**: cloud client; project id from `.agents`
**Requirement**: SEC-08, SEC-09, SEC-12, SEC-13, SEC-16

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Download only after successful link verification (SEC-12)
- [x] Failed verification denies download, no cache populated (SEC-13)
- [x] Runtime read returns decrypted value without rendering/logging (SEC-08, SEC-09)
- [x] Evict on demotion/downgrade/revoke (SEC-16)
- [x] Unit tests cover verify-pass, verify-fail, evict branches
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/lilka/secrets`
- [x] Test count: ≥4 tests pass (no silent deletions) — 5 tests pass

**Tests**: unit
**Gate**: full

**Commit**: `feat(secrets): verify project link before caching secrets`

---

## Phase Execution Map

Visual summary (see Execution Plan above for the authoritative edge list):

```
Phase 1: T1 T2 T3 T4
Phase 2: T5 T6
Phase 3: T7 T8 T9
```

Cross-phase dependencies: T5 needs T4; T7 needs T6. Execution is strictly sequential.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: capability union | 1 file | ✅ Granular |
| T2: plan seed | 1 file | ✅ Granular |
| T3: metadata entity | 1 file | ✅ Granular |
| T4: secret service | 1 service + test | ✅ Granular |
| T5: secret router | 1 router + test | ✅ Granular |
| T6: module wiring | 1 module + generated | ✅ Granular |
| T7: cache table + seed | 1 entity + 1 seed | ✅ Granular (cohesive) |
| T8: safeStorage encryption | 1 service | ✅ Granular |
| T9: link verification | 1 service | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (start) | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T2 | T2→T3 | ✅ Match |
| T4 | T3 | T3→T4 | ✅ Match |
| T5 | T4 | T4→T5 | ✅ Match |
| T6 | T5 | T5→T6 | ✅ Match |
| T7 | T6 | T6→T7 | ✅ Match |
| T8 | T7 | T7→T8 | ✅ Match |
| T9 | T8 | T8→T9 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Domain service | unit | unit | ✅ OK |
| T2 | Seed/data | unit | unit | ✅ OK |
| T3 | Entity | none | none | ✅ OK |
| T4 | Domain service | unit | unit | ✅ OK |
| T5 | Router | unit | unit | ✅ OK |
| T6 | Module/generated | none | none | ✅ OK |
| T7 | Migration seed | unit | unit | ✅ OK |
| T8 | Domain service | unit | unit | ✅ OK |
| T9 | Domain service | unit | unit | ✅ OK |
