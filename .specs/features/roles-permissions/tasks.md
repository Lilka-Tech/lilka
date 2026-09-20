# Roles & Permissions Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/roles-permissions/design.md`
**Status**: Draft

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `test/TEST-RUNNER.md`, `package.json` scripts (`test`, `lint`, `typecheck`), `biome.json`. Tests are NOT co-located: they mirror the source tree under `test/unit/server/...` with `.test.ts` suffix, using `bun:test` and the `@/` path alias. Existing sample: `test/unit/server/api/projects/domain/use-cases/manage-project-member.use-case.test.ts`.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain policy / service / use-case | unit | All branches; 1:1 to spec ACs; every listed edge case | `test/unit/server/api/projects/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Router (inbound) | unit | Each procedure: happy + denied path (prototype-call pattern) | `test/unit/server/api/projects/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Entity / enum type | none | build gate only | - | `bun run typecheck && bun run lint` |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | After tasks with unit tests only | `bun run test:bounded -- bun test test/unit/server/api/projects` |
| Full | After tasks touching routers + use-cases | `bun run test:bounded -- bun test test/unit/server/api/projects` |
| Build | After phase completion or entity/enum-only tasks | `bun run typecheck && bun run lint` |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order. Arrows show every dependency, including cross-phase edges.

### Phase 1: Policy Foundation

```
T1 → T2
```

### Phase 2: Role Migration

```
T1 → T3
T3 → T4
T4 → T5
T2 → T5
```

### Phase 3: Enforcement Wiring

```
T5 → T6
T6 → T7
T7 → T8
```

---

## Task Breakdown

### T1: Create ProjectRole type and ProjectAccessPolicy ✅ Done

**What**: Define `ProjectRole` (`manager|non_manager`), `ProjectPermission`, and the pure `ProjectAccessPolicy.allows` lookup.
**Where**: `src/server/api/projects/domain/policies/project-access.policy.ts`
**Depends on**: None
**Reuses**: `src/server/api/tenancy/domain/policies/tenant-rbac.policy.ts` (shape)
**Requirement**: ROLE-05, ROLE-06, ROLE-07, ROLE-08

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `ProjectRole` and `ProjectPermission` exported
- [x] `manager` maps to all permissions; `non_manager` to `project:read` + `resources:write` only
- [x] Unit tests cover both roles × every permission (allow/deny matrix)
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥6 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T2: Create ProjectMembershipService ✅ Done

**What**: Service that resolves a user's project role and enforces a permission (fail-closed).
**Where**: `src/server/api/projects/domain/services/project-membership.service.ts`
**Depends on**: T1
**Reuses**: `CurrentTenantService.require` pattern; `ProjectRepository`
**Requirement**: ROLE-09, ROLE-10, ROLE-11, ROLE-12, ROLE-13

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `resolveRole` returns role or null; `require` throws `ForbiddenException` when denied
- [x] Fail-closed when membership unresolved (ROLE-13)
- [x] Unit tests cover allow, deny, and unresolved-membership branches
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥5 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T3: Migrate ProjectMemberEntity role to manager/non_manager ✅ Done

**What**: Change `role` column type/default to `'manager' | 'non_manager'` (default `non_manager`).
**Where**: `src/server/api/projects/domain/entities/project-member.entity.ts` (modify)
**Depends on**: T1
**Reuses**: `ProjectRole` from T1
**Requirement**: ROLE-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `role` typed as `ProjectRole`, default `'non_manager'`
- [x] No references to old union remain in the entity
- [x] Gate check passes: `bun run typecheck && bun run lint`

**Note**: The entity type migration ripples to direct consumers (repository/adapter `updateMemberRole` signature, `ProjectEntity.membershipRole`). To keep the project-wide `typecheck` gate green: the owner member row value migrated `owner`→`manager` (behavioral verification in T4); the obsolete `viewer` sync guard in `sync-project.use-case.ts` was removed (non_manager may edit per AD-001); `manage-project-member.use-case.ts` `setRole` call carries a temporary `as ProjectRole` bridge (fully rewritten in T5); the `joinByActiveInvite` insert bridges `invite.role` (invite vocabulary migrated in T7/T8). Repo-wide `bun run lint` reports 42 errors — all in pre-existing dirty files unrelated to this feature; zero diagnostics originate from `server/api/projects` (verified). Two biome warnings on the policy (static-only class, `non_manager` naming) match the mirrored `TenantRbacPolicy` shape and AD-007 vocabulary and are not errors.

**Tests**: none
**Gate**: build

---

### T4: Owner joins as manager on project creation ✅ Done

**What**: Ensure `createWithOwnerMember` assigns the owner member row `role='manager'`.
**Where**: `src/server/api/projects/domain/use-cases/create-project.use-case.ts` and the repository adapter (modify)
**Depends on**: T3
**Reuses**: existing `createWithOwnerMember`
**Requirement**: ROLE-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Owner member row is created with `manager`
- [x] Unit test asserts owner role is `manager` on create
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥1 new test passes (no silent deletions)

**Note**: The owner-row value migrated `owner`→`manager` in the adapter during T3 (compilation). T4 adds the behavioral assertion: new `test/unit/server/api/projects/outbound/adapters/typeorm-project.repository.test.ts` asserts the constructed owner member equals `{ projectId, userId, role: 'manager' }`. Two pre-existing tests under `test/unit/server/marketplace/projects` that exercise the same api/projects source were migrated to the new vocabulary (owner-row assertion `owner`→`manager`; the removed `viewer` sync guard test replaced with a `non_manager`-can-sync test per AD-001) to keep the suite green.

**Tests**: unit
**Gate**: quick

---

### T5: Rewrite ManageProjectMemberUseCase for role-based enforcement ✅ Done

**What**: Replace `assertOwner` with `ProjectMembershipService.require('members:manage')`; change `setRole` signature to `ProjectRole`; guard last-Manager and owner.
**Where**: `src/server/api/projects/domain/use-cases/manage-project-member.use-case.ts` (modify) + its test file
**Depends on**: T2, T4
**Reuses**: `ProjectMembershipService` (T2)
**Requirement**: ROLE-02, ROLE-04, ROLE-14, ROLE-15

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Manager can set roles; Non-Manager is denied (`ForbiddenException`)
- [x] Promote/demote works; last-Manager self-demote rejected (ROLE-14); owner not removable (ROLE-15)
- [x] Existing test rewritten to `manager/non_manager` (no `admin/editor/viewer` left)
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥7 tests pass (no silent deletions)

**Note**: The `project-sharing-v0.use-cases.test.ts` (marketplace path, same api source) was migrated to the new constructor signature (`repository`, `membership`) and `non_manager` vocabulary.

**Tests**: unit
**Gate**: full

**Commit**: `feat(projects): enforce manager/non_manager roles in member management`

---

### T6: Gate ProjectRouter mutations by manager role ✅ Done

**What**: Add `membership.require(...)` at the top of member/invite procedures and update the role input zod schema to `ProjectRole`.
**Where**: `src/server/api/projects/inbound/routers/project.router.ts` (modify) + router test
**Depends on**: T5
**Reuses**: existing router `require()` convention; `project-router-sharing-tenancy.test.ts` style
**Requirement**: ROLE-05, ROLE-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Each mutating procedure calls `membership.require` (or `currentTenant.require`) first
- [x] Role input schema uses `ProjectRole`
- [x] Router test asserts denied path for Non-Manager
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥2 tests pass (no silent deletions)

**Note**: `membership.require(userId, projectId, 'members:manage')` gates `createProjectInvite`, `revokeProjectInvite`, `rotateProjectInvite`, `setProjectMemberRole`, `removeProjectMember`. `ManageProjectMemberInputSchema.role` migrated to `z.enum(['manager','non_manager'])`. Router injects `ProjectMembershipService` (registered in T2).

**Tests**: unit
**Gate**: full

**Commit**: `feat(projects): gate project mutations by manager role`

---

### T7: Default invite role to non_manager ✅ Done

**What**: Change the created invite's default role from `editor` to `non_manager`.
**Where**: `src/server/api/projects/domain/use-cases/create-project-invite.use-case.ts` (modify) + its test
**Depends on**: T6
**Reuses**: existing invite use-case
**Requirement**: ROLE-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Invite default role is `non_manager`
- [x] Unit test asserts the invite role default
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/projects`
- [x] Test count: ≥1 new test passes (no silent deletions)

**Note**: Also migrated `ProjectInviteEntity.role` type/default (`editor`→`non_manager`, typed `ProjectRole`) and `ProjectInviteOutputSchema.role` literal (`editor`→`non_manager`) so the invite carries the canonical vocabulary end to end.

**Tests**: unit
**Gate**: quick

**Commit**: `feat(projects): default project invites to non_manager`

---

### T8: Sweep remaining admin/editor/viewer references and regenerate tRPC ✅ Done

**What**: Remove all lingering `admin|editor|viewer` references (DTOs, mappers, seeds, fixtures); regenerate tRPC artifacts.
**Where**: `src/server/api/projects/**` (DTOs/mappers), any seed/fixtures, `src/client/lilka/trpc` (generated)
**Depends on**: T7
**Reuses**: `bun run generate` pipeline
**Requirement**: ROLE-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] No `admin|editor|viewer` role references remain in projects module (grep clean)
- [x] tRPC artifacts regenerated (`bun run generate`) and committed
- [x] Gate check passes: `bun run typecheck && bun run lint`

**Note**: Swept the last source reference (`ProjectOutputSchema.role` enum → `['manager','non_manager']`), removed the T3 `invite.role as ProjectRole` bridge cast, and migrated stale `role: 'editor'` member fixtures + a stale test title across the marketplace/projects test tree to `non_manager`. Cross-module consequence: `cloud-tasks` `TypeOrmCloudProjectMembershipAdapter.ROLE_RANK` referenced the retired `owner/admin/editor/viewer` ranks; after the entity migration `manager/non_manager` were unranked (rank 0), which would have denied all cloud-task project access. Remapped `ROLE_RANK` to `{ manager: 4, non_manager: 2 }` (non_manager satisfies the `editor`/`viewer` minimums per AD-001) to preserve authorization behavior. `bun run generate` ran successfully; it produced NO change to `src/client/lilka/trpc/api.ts` (the generator references DTO schemas by import rather than inlining role literals) and no feature-attributable change to `server.ts` — the only `server.ts` diff is a pre-existing, unrelated chat/messages change that must not be committed by this feature. No generated artifact was therefore staged.

**Tests**: none
**Gate**: build

**Commit**: `refactor(projects): remove legacy role vocabulary and regenerate trpc`

---

## Phase Execution Map

Visual summary (see Execution Plan above for the authoritative edge list):

```
Phase 1: T1 → T2
Phase 2: T3 → T4 → T5
Phase 3: T6 → T7 → T8
```

Cross-phase dependencies: T3 needs T1; T5 needs T2; T6 needs T5. Execution is strictly sequential - there is no intra-phase parallelism.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: Policy + type | 1 file | ✅ Granular |
| T2: Membership service | 1 file | ✅ Granular |
| T3: Entity role migration | 1 file | ✅ Granular |
| T4: Owner-as-manager on create | 1 use-case + adapter method | ✅ Granular (cohesive) |
| T5: Rewrite member use-case | 1 use-case + test | ✅ Granular |
| T6: Router gating | 1 router + test | ✅ Granular |
| T7: Invite default role | 1 use-case + test | ✅ Granular |
| T8: Sweep + regenerate | mechanical cleanup | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (start) | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T1 | T1→T3 | ✅ Match |
| T4 | T3 | T3→T4 | ✅ Match |
| T5 | T2, T4 | T2→T5, T4→T5 | ✅ Match |
| T6 | T5 | T5→T6 | ✅ Match |
| T7 | T6 | T6→T7 | ✅ Match |
| T8 | T7 | T7→T8 | ✅ Match |

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Domain policy | unit | unit | ✅ OK |
| T2 | Domain service | unit | unit | ✅ OK |
| T3 | Entity/enum | none | none | ✅ OK |
| T4 | Use-case | unit | unit | ✅ OK |
| T5 | Use-case + test | unit | unit | ✅ OK |
| T6 | Router | unit | unit | ✅ OK |
| T7 | Use-case | unit | unit | ✅ OK |
| T8 | Generated/DTO cleanup (no logic) | none | none | ✅ OK |
