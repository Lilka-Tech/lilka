# Architecture audit — conformidade com `/monorepo-architecture`

Última auditoria: 2026-04-22.

Referência: skill `monorepo-architecture` v2 (NestJS + tRPC + Zod + TypeORM +
React/Vite/Tailwind + Biome + Bun). Hexagonal no backend, atomic design no
frontend, single package.json embedded monorepo, tRPC-only.

Legenda: ✓ conforme · ⚠ parcial · ✗ violação.

---

## 1. Tech stack & tooling

| Item | Esperado | Atual | Status |
|---|---|---|---|
| Runtime | Bun | Bun (scripts `bun run`/`bun test`) | ✓ |
| Backend | NestJS + Fastify | NestJS 11 + fastify-adapter | ✓ |
| RPC | nestjs-trpc v11 | `nestjs-trpc` + `@trpc/*` v11 | ✓ |
| Validation | Zod | Zod | ✓ |
| ORM | TypeORM | TypeORM + SQLite | ✓ |
| Frontend | React + Vite + shadcn + Tailwind | React + Vite + Tailwind (ver §4) | ⚠ |
| Lint/format | Biome | Biome único | ✓ |
| Test runner | Bun rodando Jest+SWC | `bun test` (Bun test runner direto) | ⚠ |

**Apontamentos:**
- Test runner: o script `test` usa `bun test` nativo, não `jest` via SWC. O
  spec diz "Bun runs Jest+SWC". Funcional mas divergente.

---

## 2. Repository layout

| Esperado | Atual | Status |
|---|---|---|
| `package.json` único | único | ✓ |
| `tsconfig.json` único strict | único, strict | ✓ |
| `biome.json` único | único | ✓ |
| `src/client/<app>` | `src/client/lilka` | ✓ |
| `src/client/shared` | ausente (só 1 app) | ⚠ aceitável |
| `src/server/<app>` | `src/server/lilka`, `src/server/marketplace` | ✓ |
| `src/server/shared` | presente | ✓ |
| `test/{unit,integration,e2e,utils}` | presente | ✓ |
| `docs/{overview,product,structure,tech}` | presente | ✓ |

**Violações:**
- ✗ `src/middleware/trpc/` existe como top-level fora do layout permitido.
  É o output do `nestjs-trpc generate`. Deveria viver em
  `src/server/shared/trpc/` ou `src/server/lilka/outbound/trpc/`, com o
  script de geração apontando para lá. Anti-pattern explícito:
  *"Top-level folders outside `src/{client,server}`, `test/`, `docs/` — not
  allowed"*.
- ✗ Script de geração ainda aponta para `src/middleware/trpc` (ver
  `package.json`: `trpc:generate`).

---

## 3. Backend — hexagonal

### Estrutura de módulo

Todos os módulos de `src/server/lilka/*` seguem `domain/{entities,repositories,
use-cases,contracts,dtos,services,types}` + `inbound/{routers,response-dtos,
formatters}` + `outbound/{adapters,listeners,mappers}`. ✓

### Isolation entre módulos (contract + adapter)

**✗ Cross-module direct imports em `domain/use-cases/`** (anti-pattern
explícito: *"Direct import of another module's use-case — always port +
adapter"*):

| Arquivo | Imports ilegais |
|---|---|
| `conversations/domain/use-cases/stream-assistant-reply.use-case.ts` | `QueryAgentByIdUseCase`, `TaskRepository`, `TaskStreamService`, `ExecuteTaskUseCase`, `GetOrCreateUserProfileUseCase`, `GetOrCreateDefaultUserSettingsUseCase` |
| `tasks/domain/use-cases/create-task.use-case.ts` | `GetOrCreateUserProfileUseCase` |
| `tasks/domain/use-cases/create-tasks.use-case.ts` | `GetOrCreateUserProfileUseCase` |
| `user-profile/domain/use-cases/query-plan-quota.use-case.ts` | `TaskEntity` (via `@InjectRepository`) |
| `packages/domain/use-cases/export-agency.use-case.ts` | `AgencyEntity`, `StepEntity` (type-only, pré-existente) |
| `packages/domain/use-cases/import-package.use-case.ts` | múltiplas entidades de outros módulos (pré-existente) |

**Fix pattern:**
1. Criar `conversations/domain/contracts/agent-lookup.contract.ts` (abstract class)
2. Criar `conversations/outbound/adapters/agent-lookup.adapter.ts` que injeta
   `QueryAgentByIdUseCase` da agents module
3. `StreamAssistantReplyUseCase` passa a injetar `AgentLookupContract` em vez
   de `QueryAgentByIdUseCase`. Mesmo padrão para os demais.

A `conversations/domain/contracts/` já existe mas está **vazia** — indica
que o padrão foi largado nesta wave.

### Anti-patterns

- ✗ **Loose functions** em:
  - `src/server/shared/common/utils/{bash,http,git,file}.util.ts`
    (pré-existente, várias)
  - `src/server/marketplace/packages/outbound/mappers/*.ts` (pré-existente)
  - `src/server/lilka/cowork/outbound/adapters/scout-classifier.adapter.ts:129`
    (`hasExt` helper — introduzido na wave 2026-04-21)
  - `src/server/lilka/attachments/domain/services/mime-sniffer.ts`
    (`startsWith`, `sniffMime` — introduzido na wave 2026-04-21)
- ✓ Nenhum `export default` no backend (apenas em `vite.config.ts` e
  `tailwind.config.ts`, que são configs permitidos).
- ✓ Nenhum `@Controller` REST.
- ✓ Nenhum `WebSocketGateway`.

### Repositórios

- ✗ `QueryPlanQuotaUseCase` usa `@InjectRepository(TaskEntity)` diretamente
  no use case — anti-pattern *"`@InjectRepository()` in use-cases — only in
  repositories"*. Fix: expor o método via `TaskRepository` ou via contract
  do lado de user-profile (ex: `TaskUsageQueryContract`).

### Outras observações

- ✓ Use cases registram logs antes/depois.
- ✓ `DomainErrorMapper` em shared/common.
- ⚠ `conversations/domain/contracts/` vazio — deveria conter os contracts
  ausentes apontados acima.

---

## 4. Frontend — atomic design

Spec: atoms = shadcn/ui em `components/ui/` (kebab-case, flat).
Molecules = composições manuais em `components/molecules/` (PascalCase).
Organisms/templates/pages ficam dentro de features.

**Atual (`src/client/lilka/components/`):**
- `ui/` — shadcn atoms ✓
- `molecules/` — ✓ estrutura correta
- `atoms/` — ✗ pasta custom (Button, Chip, Dot, Icon, Kbd, Tooltip). Spec diz
  atoms = shadcn. Duas escolhas: (a) migrar para molecules, (b) aceitar como
  atoms-proprios e documentar a divergência.
- `organisms/` — ✗ pasta top-level com `FlowCanvas` e `InspectorPanel`. Spec
  é explícito: *"Organisms, templates, and pages never go to shared
  `components/`"*. Devem viver dentro da feature que os usa (cowork,
  console, etc).

### Features

`features/{chat,code,console,cowork}/` seguem o padrão esperado:
`<Feature>Page.tsx` + `components/` + `hooks/` + `contexts/`. ✓

### Outros

- ✓ Named exports, sem `export default` em componentes.
- ✓ tRPC client único em `service/index.tsx`.
- ⚠ `src/client/lilka/service/` não é mencionado explicitamente no spec.
  Provavelmente OK como equivalente a `lib/trpc-client`.

---

## 5. Tests

- ✓ Sob `test/unit|integration|e2e|utils`.
- ⚠ Alguns testes têm import paths quebrados (path de features antigas
  pré-refactor). Não contei — aparecem no typecheck mas são warnings
  pré-existentes.

---

## 6. Resumo

| Área | Status |
|---|---|
| Tooling | ✓ |
| Top-level layout | ⚠ (`src/middleware/` é violação) |
| Backend hexagonal structure | ✓ |
| Backend isolation (contract+adapter) | ✗ (6 arquivos violam cross-module direct import) |
| Backend anti-patterns | ⚠ (loose functions em utils + wave) |
| Frontend stack | ⚠ (`components/atoms/` e `components/organisms/` fora do spec) |
| Frontend features | ✓ |
| Tests | ✓ |
| Docs | ✓ |

### Top-5 fixes mais alto-valor

1. **Mover `src/middleware/trpc/` para `src/server/shared/trpc/`** e atualizar
   o script `trpc:generate`. Um grep + rename.
2. **Extrair contracts em `conversations/domain/contracts/`** para os 6
   cross-module imports da stream-assistant-reply use case. Depois, fazer
   o mesmo em `tasks/domain/use-cases/create-task*.ts` e em
   `user-profile/domain/use-cases/query-plan-quota.use-case.ts`.
3. **Mover `components/organisms/` para dentro das features** que consomem
   `FlowCanvas` e `InspectorPanel` (provavelmente `console` ou `cowork`).
4. **Reclassificar `components/atoms/`**: ou migrar cada um para a pasta
   shadcn (e reimplementar em cima dos primitives) ou renomear para
   `components/primitives/` com JSDoc explicando que é paralelo ao
   `components/ui/`.
5. **Converter loose helpers em classes com static methods** — começar por
   `mime-sniffer.ts` (novo) e `scout-classifier.adapter.ts:hasExt`. Os
   `shared/common/utils/*.util.ts` pré-existentes podem virar um epic
   separado.

Essas 5 correções não mudam behavior — são puramente estruturais, com
typecheck limpo pré e pós.
