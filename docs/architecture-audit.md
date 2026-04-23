# Architecture audit — conformidade com `/monorepo-architecture`

Última auditoria: 2026-04-22 (ajustes aplicados em `08025515`).

Referência: skill `monorepo-architecture` v2 (NestJS + tRPC + Zod + TypeORM +
React/Vite/Tailwind + Biome + Bun). Hexagonal no backend, atomic design no
frontend, single package.json embedded monorepo, tRPC-only.

Legenda: ✓ conforme · ⚠ parcial · ✗ violação.

---

## Status após correções

| Área | Antes | Depois |
|---|---|---|
| Tooling | ✓ | ✓ |
| Top-level layout | ⚠ `src/middleware/` fora | ✓ |
| Backend hexagonal | ✓ | ✓ |
| Backend isolation | ✗ 6 cross-module direct | ✓ (via contract+adapter) |
| Backend anti-patterns | ⚠ loose funcs wave | ✓ (wave); ⚠ (pré-wave em utils/) |
| Frontend features | ✓ | ✓ |
| Frontend shared comps | ⚠ organisms/ shared; atoms/ custom | ✓ organisms/ movidos; ⚠ atoms/ documentado |
| Tests | ✓ | ✓ |
| Docs | ✓ | ✓ |

---

## O que foi corrigido (commit `08025515`)

### Layout

- **`src/middleware/trpc/` → `src/server/shared/trpc/`**: git mv preservou
  history. Script `trpc:generate` aponta para o novo output. `biome.json`
  ignore ajustado. 3 importers atualizados. O `trpc:marketplace:generate`
  não foi tocado.
- **`components/organisms/` → dentro de features**: consumidores de
  `FlowCanvas` e `InspectorPanel` estavam 100% na feature `console`, então
  moveram para `features/console/components/{FlowCanvas,InspectorPanel}/`.
  6 imports atualizados.

### Hexagonal isolation (contract + adapter)

**conversations module** — criado o stack completo que estava ausente:
- `domain/contracts/`: `AgentLookupContract`, `UserSettingsLookupContract`,
  `UserProfileLookupContract`, `TaskOrchestratorContract`
- `domain/types/`: `AgentDetails`, `UserSettingsDefaults`,
  `UserProfileRef`, `TaskProgressChunk` narrow (não vazam entidades
  TypeORM de outros módulos)
- `outbound/adapters/`: 4 adapters que injetam os use cases upstream
- `conversations.module.ts`: registra 4 `{ provide, useClass }` tuples
- `StreamAssistantReplyUseCase` reescrito para injetar só contracts —
  remove 6 imports diretos de outros módulos

**user-profile module**:
- `domain/contracts/task-usage-query.contract.ts` — método único para
  ler métricas de tasks no período
- `outbound/adapters/task-usage-query.adapter.ts` — **não** usa
  `@InjectRepository` (regra estrita da skill: só permitido em
  `domain/repositories/*.repository.ts`). Injeta a `TaskRepository`
  exportada pelo TasksModule.
- Nova method `TaskRepository.findUsageInPeriodForProfile` preserva
  semântica `userProfileId = :id OR IS NULL` para o fallback single-user
- `QueryPlanQuotaUseCase` não usa mais `@InjectRepository(TaskEntity)`
- `TypeOrmModule.forFeature([TaskEntity])` removido de UserProfileModule

### Ciclo quebrado (TasksModule ⇄ UserProfileModule)

Uma versão inicial do refactor criou um ciclo:
- TasksModule importaria UserProfileModule (para `UserProfileLookupAdapter`
  resolver userProfileId na criação de tasks)
- UserProfileModule importaria TasksModule (para
  `TaskUsageQueryAdapter` ler métricas)

O spec proíbe ciclos (`"Circular dependencies are forbidden. Never use
forwardRef()"`). Fix:

- Removidos `tasks/domain/contracts/user-profile-lookup.contract.ts` e o
  adapter correspondente
- `CreateTaskUseCase` / `CreateTasksUseCase` voltam a aceitar
  `userProfileId` via input do caller. Conversations adapter popula via
  seu próprio `UserProfileLookupContract` (conversations→user-profile,
  direção única). Mutações diretas via tRPC `createTask` criam com
  `userProfileId=null` — `QueryPlanQuotaUseCase` já tratava via
  `IsNull()` fallback.
- TasksModule não importa mais UserProfileModule. Direção única:
  user-profile → tasks via outbound adapter.

### Anti-patterns (loose functions)

- `mime-sniffer.ts`: `sniffMime`/`startsWith` + constantes top-level →
  classe `MimeSniffer` com static methods. Consumer atualizado.
- `scout-classifier.adapter.ts`: loose `hasExt` → classe
  `ScoutFileExtensions` com static method. 5 call-sites atualizados.

### Docs

- `components/atoms/index.ts` ganhou JSDoc explicando a divergência
  intencional com o spec (spec pede atoms=shadcn em `ui/`; Lilka mantém
  atoms/ custom paralelo). Novos componentes primeiro tentam `ui/`.

---

## Violações remanescentes (não críticas, fora do escopo desta wave)

### Pré-existentes (não da wave 2026-04-21)

- **Loose functions em `src/server/shared/common/utils/*.util.ts`**:
  `bash.util.ts`, `http.util.ts`, `git.util.ts`, `file.util.ts` — 14
  funções top-level. Refactor para classes com static methods (ex:
  `class FileUtil { static validatePath(...) }`). Escopo: 4 arquivos,
  ~15 call-sites.
- **Loose functions em `src/server/marketplace/packages/outbound/mappers/*`**:
  `toPackageAgency`, `toPackageStep`, `toPackageAgent`, `toPackageSkill`.
  Fix: embalar em classe.
- **`packages/domain/use-cases/{export-*,import-package}.use-case.ts`
  importam entidades de outros módulos** (AgencyEntity, AgentEntity,
  StepEntity, CommandEntity, etc). Inerente à feature de export/import
  cross-module. Corrigir seria criar uma interface/DTO de "package
  snapshot" por tipo de entidade, o que é um epic inteiro do marketplace.
- **Test runner**: `bun test` nativo em vez de "Bun rodando Jest+SWC"
  mencionado no spec. Migração opcional; testes atuais passam.

### Escolhas documentadas (divergências aceitas)

- **`src/client/lilka/components/atoms/`** paralelo ao `components/ui/`:
  atoms pré-existentes antes da adoção do shadcn. JSDoc no index.ts
  explica. Novos componentes devem ir para `ui/`.

---

## Validação

- `bun run trpc:generate` → 26 routers, 146 procedures, sem novos
  warnings.
- `bunx tsc --noEmit` (excluindo `test/`, `marketplace/packages/domain/
  services`, `marketplace/listings/domain`, `server/marketplace/packages/
  domain/types` — todos pré-existentes) → zero erros.
- `grep -rn "from '@/server/lilka/.*/domain" src/server/lilka/*/domain/
  use-cases` → retorna apenas `packages/import-package.use-case.ts`
  (inerente à feature, documentado acima).
- `grep -rn "@/middleware/trpc" src` → zero matches.
- `ls src/client/lilka/components/organisms` → diretório não existe.
- `forwardRef()` no codebase → zero ocorrências.
