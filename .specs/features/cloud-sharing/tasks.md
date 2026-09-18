# Cloud Sharing (Pro) Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/cloud-sharing/design.md`
**Status**: Draft

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: `package.json` (scripts), `src/infrastructure/repo/biome.json`; test convention from existing `test/unit/server/**` samples (bun:test, non-co-located, `.test.ts`, alias `@/`). Confirmed in STATE.md Handoff.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain service (CloudProjectFileService, MeteringService, LifecycleService) | unit | All branches; 1:1 a ACs; todos os edge cases listados | `test/unit/server/api/cloud/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Use-case (Publish/Pull/Push/Delete) | unit | Happy + falha/autorização por AC | `test/unit/server/api/cloud/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Policy/entitlement extension | unit | Nova capability permitida/negada | `test/unit/server/api/billing/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Router (tRPC) | unit | Enforcement de papel/plano + happy por rota | `test/unit/server/api/cloud/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Outbound store/repository (blob, typeorm) | unit | Caminhos-chave + erro (checksum/size/escopo/version-match) | `test/unit/server/api/cloud/**/*.test.ts` | `bun run test:bounded -- bun test <path>` |
| Entity / metric union / migration / module wiring | none | - (build gate) | - | build gate only |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | Após tasks com testes unit | `bun run test:bounded -- bun test <path>` |
| Full | (mesmo runner; não há e2e separado neste módulo) | `bun run test:bounded -- bun test <path>` |
| Build | Após fase / tasks só de entity/config/wiring | `bun run typecheck && bun run lint` (e `bun run generate` quando tocar router tRPC) |

---

## Execution Plan

Phases are ordered and run sequentially - each phase completes before the next begins, and tasks within a phase execute in order.

### Phase 1: Domain foundation (entities, metric, entitlement, ports)

Independent tasks; run in order T1, T2, T3, T4 (no inter-task dependencies within the phase).

```
T1
T2
T3
T4
```

### Phase 2: Storage, versioning, metering, lifecycle (domain services)

```
T4 -> T5
T3 -> T6
T5 -> T7
T6 -> T7
T6 -> T8
```

### Phase 3: Use-cases, router, wiring

```
T2 -> T9
T7 -> T9
T8 -> T9
T9 -> T10
T10 -> T11
T11 -> T12
```

---

## Task Breakdown

### T1: Adicionar métrico `storage_byte_hours` ao union de UsageMetric

**What**: Estender o type `UsageMetric` com `'storage_byte_hours'`.
**Where**: `src/server/api/billing/domain/entities/usage-event.entity.ts` (modify)
**Depends on**: None
**Reuses**: union `UsageMetric` existente
**Requirement**: CLOUD-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `'storage_byte_hours'` presente no union
- [x] `bun run typecheck` sem erros

**Tests**: none
**Gate**: build

---

### T2: Estender `PaidCapability` com `cloud_sharing`

**What**: Adicionar `'cloud_sharing'` ao type `PaidCapability` e permitir seu `require`.
**Where**: `src/server/api/billing/domain/services/entitlement.policy.ts` (modify)
**Depends on**: None
**Reuses**: `EntitlementPolicy.require`
**Requirement**: CLOUD-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `'cloud_sharing'` no union `PaidCapability`
- [x] Teste unit: `require(tenant, 'cloud_sharing')` nega sem a capability e permite com ela
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/billing/entitlement-cloud-sharing.test.ts`
- [x] Test count: 2 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T3: Criar `CloudProjectFileEntity`

**What**: Entidade de arquivo versionado por projeto com `@Unique(['projectId','path'])`, `version`, `state`.
**Where**: `src/server/api/cloud/domain/entities/cloud-project-file.entity.ts`
**Depends on**: None
**Reuses**: padrão de `ProjectMemberEntity` (`@Unique`, colunas typeorm)
**Requirement**: CLOUD-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Campos do design (id, tenantId, projectId, path, objectKey, checksum, size, version, state, timestamps)
- [x] `@Unique(['projectId','path'])`
- [x] `bun run typecheck` sem erros

**Tests**: none
**Gate**: build

---

### T4: Criar `ProjectSharingStateEntity` + porta `CloudProjectFileStorePort`

**What**: Entidade de estado de compartilhamento e a porta abstrata do store de blob.
**Where**: `src/server/api/cloud/domain/entities/project-sharing-state.entity.ts` + `src/server/api/cloud/domain/cloud-project-file.port.ts`
**Depends on**: None
**Reuses**: `CloudPublishedBundlePort` (assinatura da porta)
**Requirement**: CLOUD-10

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Entidade com status/readOnlySince/retentionEndsAt
- [x] Porta abstrata `put/read/delete` definida
- [x] `bun run typecheck` sem erros

**Tests**: none
**Gate**: build

---

### T5: Implementar `CloudProjectFileStore` (blob)

**What**: Store de blob endereçado por checksum, escopado por tenant/projeto, write atômico temp+rename.
**Where**: `src/server/api/cloud/outbound/cloud-project-file.store.ts`
**Depends on**: T4
**Reuses**: `CloudPublishedBundleStore` (padrão de checksum/objectKey/escopo/temp+rename)
**Requirement**: CLOUD-16

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `put` grava atômico e retorna `{objectKey, checksum, size}`
- [x] `read` valida escopo + checksum + size (lança em mismatch)
- [x] Teste unit: put→read round-trip; erro em checksum/size/escopo inválidos
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/cloud-project-file.store.test.ts`
- [x] Test count: 4 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T6: Criar `CloudProjectFileRepository` + `updateIfVersionMatches` (typeorm)

**What**: Repositório com leitura por projeto e update atômico por versão de arquivo.
**Where**: `src/server/api/cloud/domain/repositories/cloud-project-file.repository.ts` + `src/server/api/cloud/outbound/typeorm-cloud-project-file.repository.ts`
**Depends on**: T3
**Reuses**: `updateSnapshotIfVersionMatches` do `typeorm-project.repository.ts` (padrão de update condicional por versão)
**Requirement**: CLOUD-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `listByProject`, `findByPath`, `insertInitial`, `updateIfVersionMatches` implementados
- [x] `updateIfVersionMatches` retorna null quando a versão base não casa
- [x] Teste unit: match incrementa versão; mismatch retorna null
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/cloud-project-file.repository.test.ts`
- [x] Test count: 3 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T7: Implementar `CloudProjectFileService` (versão + conflito)

**What**: Serviço de publish/pull/push com detecção de conflito por arquivo.
**Where**: `src/server/api/cloud/domain/services/cloud-project-file.service.ts`
**Depends on**: T5, T6
**Reuses**: padrão de `{status:'ok'|'conflict', version}` do `SyncProjectUseCase`
**Requirement**: CLOUD-06

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] `publish` grava versão inicial; `pull` retorna manifest atual; `push` aceita se base casa, senão `conflict`
- [x] Teste unit: push base-atual aceita e versiona; push base-desatualizada → conflict; push concorrente só o 1º casa
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/cloud-project-file.service.test.ts`
- [x] Test count: 5 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T8: Implementar metering + lifecycle services

**What**: `ProjectStorageMeteringService` (grava `storage_byte_hours`, arredonda inteiro, pula ≤0) e `CloudProjectSharingLifecycleService` (read-only/retenção/arquivamento).
**Where**: `src/server/api/cloud/domain/services/project-storage-metering.service.ts` + `src/server/api/cloud/domain/services/cloud-project-sharing-lifecycle.service.ts`
**Depends on**: T6
**Reuses**: `UsageLedgerService` (padrão `CloudRunBillingService`); padrão de estado+grace do `CloudDataLifecycleService`; env `CLOUD_PROJECT_RETENTION_DAYS` default 30
**Requirement**: CLOUD-11

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Metering: `Math.floor`, pula quantity ≤0, idempotencyKey por período; nunca bloqueia escrita
- [x] Lifecycle: `enterReadOnly` marca estado + retentionEndsAt; `archiveIfRetentionElapsed` arquiva após retenção; leitura mantida durante retenção
- [x] Teste unit: metering pula 0/negativo e grava positivo; lifecycle read-only→retenção→arquivamento
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/project-storage-metering.service.test.ts test/unit/server/api/cloud/cloud-project-sharing-lifecycle.service.test.ts`
- [x] Test count: 6 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T9: Use-cases finos Publish/Pull/Push/Delete (+ auditoria)

**What**: Quatro use-cases que orquestram service + entitlement + membership + auditoria.
**Where**: `src/server/api/cloud/domain/use-cases/{publish,pull,push,delete}-project-files.use-case.ts`
**Depends on**: T2, T7, T8
**Reuses**: `EntitlementPolicy.require('cloud_sharing')`, `ProjectMembershipService.require`, padrão `cloud_audit_event`
**Requirement**: CLOUD-04

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Publish exige Pro (`cloud_sharing`) + `project:manage`; Push exige `resources:write`; Delete exige `project:manage`
- [x] Secrets nunca escritos como arquivo (guard explícito)
- [x] Cada operação registra evento de auditoria
- [x] Teste unit: negação sem plano; negação de papel; auditoria emitida
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/cloud-project-files.use-cases.test.ts`
- [x] Test count: 6 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

---

### T10: `CloudProjectFilesRouter` (tRPC) + enforcement por request

**What**: Router tRPC com publish/pull/push/delete e enforcement plano+papel por procedure.
**Where**: `src/server/api/cloud/inbound/cloud-project-files.router.ts` + DTOs em `src/server/api/cloud/inbound/dtos/cloud-project-files.dto.ts`
**Depends on**: T9
**Reuses**: padrão do `ProjectRouter` (`currentTenant.require` + `membership.require`)
**Requirement**: CLOUD-05

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Procedures publish/pull/push/delete com DTOs zod
- [x] Não-membro → 403 (Forbidden) no pull/push
- [x] Teste unit: happy path por procedure; 403 de não-membro; conflito propagado no push
- [x] Gate check passes: `bun run test:bounded -- bun test test/unit/server/api/cloud/cloud-project-files.router.test.ts`
- [x] Test count: 5 tests pass (no silent deletions)

**Tests**: unit
**Gate**: quick

**Commit**: `feat(cloud-sharing): tRPC router for cloud project files`

---

### T11: Wiring no módulo + registro de entidades + regenerar tRPC

**What**: Registrar services/repos/router/entidades no `cloud.module.ts` e `entities.registry.ts`; regenerar contratos tRPC.
**Where**: `src/server/api/cloud/cloud.module.ts` (modify), `src/server/api/database/entities.registry.ts` (modify)
**Depends on**: T10
**Reuses**: padrão de providers/imports do módulo existente
**Requirement**: CLOUD-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Providers e entidades registrados
- [x] `bun run generate` atualiza `src/client/lilka/trpc/*` com o novo router
- [x] `bun run typecheck && bun run lint` sem erros

**Tests**: none
**Gate**: build

**Commit**: `chore(cloud-sharing): wire module + regenerate trpc`

---

### T12: Migração de schema (tabelas cloud_project_file + cloud_project_sharing_state)

**What**: Migração TypeORM criando as duas tabelas com índice único (projectId,path).
**Where**: `src/server/api/database/migrations/<timestamp>-CloudProjectSharing.ts`
**Depends on**: T11
**Reuses**: padrão das migrações existentes em `database/migrations`
**Requirement**: CLOUD-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [x] Migração cria as tabelas e o unique index
- [x] `bun run typecheck` sem erros
- [~] Migração aplica e reverte sem erro no ambiente de teste — NÃO aplicada em DB real (blast radius); verificada por typecheck + registro em migrations.registry

**Tests**: none
**Gate**: build

**Commit**: `feat(cloud-sharing): add cloud project file + sharing state schema`

---

## Phase Execution Map

Arrows encode actual dependencies (`Depends on`), including cross-phase (backward) edges. Execution remains strictly sequential by phase and by task order within a phase; T1-T4 have no dependencies and open Phase 1.

```
T4 -> T5
T3 -> T6
T5 -> T7
T6 -> T7
T6 -> T8
T2 -> T9
T7 -> T9
T8 -> T9
T9 -> T10
T10 -> T11
T11 -> T12
```

Execution is strictly sequential - there is no intra-phase parallelism. T1, T2, T3, T4 start Phase 1 with no dependencies.

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1: métrico | 1 type change | ✅ Granular |
| T2: capability | 1 type + guard | ✅ Granular |
| T3: entity | 1 entity | ✅ Granular |
| T4: state entity + port | 2 coesos (entidade + porta) | ⚠️ OK cohesive |
| T5: blob store | 1 store | ✅ Granular |
| T6: repository | 1 repo (+abstract) | ✅ Granular |
| T7: file service | 1 service | ✅ Granular |
| T8: metering+lifecycle | 2 services coesos (mesmo tema) | ⚠️ OK cohesive |
| T9: use-cases | 4 use-cases finos coesos (1 arquivo por op, mesmo padrão) | ⚠️ OK cohesive |
| T10: router | 1 router | ✅ Granular |
| T11: wiring | módulo+registry | ⚠️ OK cohesive |
| T12: migration | 1 migração | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram Shows | Status |
| ---- | ----------------- | ------------- | ------ |
| T1 | None | (início) | ✅ Match |
| T2 | None | (início) | ✅ Match |
| T3 | None | (início) | ✅ Match |
| T4 | None | (início) | ✅ Match |
| T5 | T4 | T4→T5 | ✅ Match |
| T6 | T3 | (T3 fase 1 → T6 fase 2) | ✅ Match (backward) |
| T7 | T5, T6 | T5→...→T7, T6→T7 | ✅ Match |
| T8 | T6 | (T6 → T8) | ✅ Match |
| T9 | T2, T7, T8 | (fase 1/2 → fase 3) | ✅ Match (backward) |
| T10 | T9 | T9→T10 | ✅ Match |
| T11 | T10 | T10→T11 | ✅ Match |
| T12 | T11 | T11→T12 | ✅ Match |

> Notas: dependências entre fases (T6→T3, T9→T2/T7/T8) apontam para trás (fase anterior), permitido. O diagrama linear por fase representa a ordem de execução sequencial; as arestas cross-phase são backward deps documentadas aqui.

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | metric union | none | none | ✅ OK |
| T2 | policy/entitlement | unit | unit | ✅ OK |
| T3 | entity | none | none | ✅ OK |
| T4 | entity + port | none | none | ✅ OK |
| T5 | outbound store | unit | unit | ✅ OK |
| T6 | repository | unit | unit | ✅ OK |
| T7 | domain service | unit | unit | ✅ OK |
| T8 | domain services | unit | unit | ✅ OK |
| T9 | use-cases | unit | unit | ✅ OK |
| T10 | router | unit | unit | ✅ OK |
| T11 | module wiring | none | none | ✅ OK |
| T12 | migration | none | none | ✅ OK |
