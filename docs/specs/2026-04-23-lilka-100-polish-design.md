# Lilka 100% — Polish, Seed e Diferenciação

**Data**: 2026-04-23
**Status**: Approved (aguardando revisão do usuário no spec escrito)
**Origem**: auditoria externa 2026-04-23 (relatório resumido abaixo) + memória `project_lilka_pending_2026-04-21.md`.

---

## Contexto

Auditoria externa do Lilka em 2026-04-23 encontrou o app **estável e operacional** após o fix de DI do NestJS. Backend, frontend e marketplace se comunicam. Três pontos críticos ficaram abertos:

1. **Seed de dados** — Marketplace e Console funcionam mas estão vazios; empty states dominam a UX.
2. **Diferenciação Cowork vs Code** — ambas manipulam arquivos; audit pede decisão estratégica.
3. **Refactor MessagesModule e PackagesModule** — redundâncias de providers.

Paralelo à auditoria, há **WIP não commitado** (~301 arquivos, 5643 deletions) que é outra wave de `monorepo-architecture`:
- Novos contracts/adapters em 8 módulos (agencies, agents, mcp, messages, packages, tasks, triggers, marketplace/users)
- Snapshot types em `messages/` (agent/command/model/task/user-settings snapshots + mappers)
- 88 arquivos deletados em `components/molecules/` e `components/ui/`
- Remoção de deps mortas (`dnd-kit`, `allotment`, `fastify/websocket`, `radix-ui/{dialog,popover,separator,switch}`, `ai-sdk-provider-opencode-sdk`)
- Adição de quality tooling (`knip`, `ts-prune`, `depcruise`, `bunfig.toml`)
- **Inclui** a refactor de MessagesModule e PackagesModule (ponto #3 do audit já está em WIP)

## Escopo do "100%"

**Polish + dados reais.** Fechar o WIP, adicionar seed demo-ready, polir empty states, decidir Cowork vs Code. **Não** inclui os epics maiores E1/E2/E3 (Scout scheduler, Attachments multimodal, Stripe) — eles seguem no backlog de `docs/TODO.md`.

Objetivo: app navegável com dados, pronto para demo interna.

## Decisões já tomadas

| # | Decisão | Escolha |
|---|---|---|
| D1 | Escopo geral | Polish + dados, sem E1/E2/E3 |
| D2 | Cowork vs Code | Manter separados (ADR) |
| D3 | Seed profundidade | Demo-ready curado (~5 agents, 2-3 agencies, 5-8 listings), idempotente, `bun run seed` |
| D4 | Sidebar Cowork | Lilka-ify a Finder sidebar (manter estrutura, aplicar tokens/ícones/transições) |
| D5 | Sequência | Linear por prioridade (Abordagem 1) |

## Arquitetura do plano — 4 fases sequenciais

```
Fase 0: Finalizar WIP refactor      → 3 commits lógicos
  ↓
Fase 1: Seed script demo-ready      → 1 commit
  ↓
Fase 2: Polish visual                → 2 commits (sidebar + empty states)
  ↓
Fase 3: ADR + diferenciação final   → 1 commit
```

**Rationale da ordem:**
- **WIP primeiro**: 301 arquivos em movimento geram conflito de merge certo com qualquer trabalho paralelo em `components/` ou features.
- **Seed antes de polish**: polish com dados reais revela problemas que telas vazias escondem (overflow, paginação, truncation).
- **ADR por último**: a decisão se solidifica depois que você viu as duas telas polidas e com dados.

---

## Fase 0 — Finalizar WIP refactor

**Quebrar em 3 commits lógicos** porque o WIP mistura 3 naturezas distintas.

### Commit 0.A — Isolation deepening

**Escopo:**
- Novos contracts e adapters em 8 módulos:
  - `agencies/` — `step-lookup.contract.ts`, `step-payload.type.ts`, `step-lookup.adapter.ts`
  - `agents/` — `model-service.contract.ts`, `skill-service.contract.ts` + adapters
  - `mcp/` — `tool-registry.contract.ts`, `tool-definition.type.ts`, `tool-registry.adapter.ts`
  - `messages/` — 5 snapshot types + 5 mappers (agent/command/model/task/user-settings)
  - `packages/` — `package-builder.contract.ts`, `package-resource.contract.ts` + adapters
  - `tasks/` — `task-progress-serializer.contract.ts`, `message-stream-input.type.ts` + adapter
  - `triggers/` — `change-trigger-status.use-case.ts`
  - `marketplace/users/` — novos contracts/adapters
- Motivação: levar isolation hexagonal mais fundo, seguindo o audit já aplicado.

**Gate:** `bun run typecheck` + `bun run test:lilka:unit` + `bun run test:marketplace:unit` passam.

### Commit 0.B — Dead code + dead deps cleanup

**Escopo:**
- 88 arquivos deletados em `components/molecules/` (ChatMessage e subcomponentes, EmptyState, ErrorBoundary, SearchableSelect, Select) e `components/ui/` (code-skeleton, command, dialog, popover, select, separator, skeleton, switch).
- `package.json`: remover `@dnd-kit/*`, `allotment`, `@fastify/websocket`, `@radix-ui/react-{dialog,popover,separator,switch}`, `ai-sdk-provider-opencode-sdk`, `@ai-sdk/provider`.
- `package.json`: adicionar `@ai-sdk/openai-compatible`, `fastify` (promovida de dep transitiva).

**Gates:**
- Acima + `grep -r "dnd-kit\|allotment\|ai-sdk-provider-opencode" src/` → zero.
- `bun run build` do client → sem erros de import quebrado.

**Risco conhecido:** algumas features podem ainda importar componentes removidos. Typecheck captura; corrigir no mesmo commit.

### Commit 0.C — Quality tooling

**Escopo:**
- Criar `test/config/bunfig.toml`, `test/config/knip.json`, `test/config/.dependency-cruiser.cjs`.
- Novos scripts em `package.json`:
  - `check:knip`
  - `check:knip:fix`
  - `check:deadcode` (ts-prune)
  - `check:depcruise`
- Atualizar scripts de teste para `bun --config=test/config/bunfig.toml test ...`.

**Gate:** `bun run check:knip && bun run check:deadcode && bun run check:depcruise` passam.

---

## Fase 1 — Seed script demo-ready

### Estrutura de arquivos

```
src/server/shared/seed/
├── seed.module.ts                 # NestJS module standalone (inclui todos use-case modules necessários)
├── seed.command.ts                # Entry point: parseia argv, cria NestApplicationContext, dispatcheia seeders
├── fixtures/
│   ├── agents.fixture.ts
│   ├── agencies.fixture.ts
│   ├── skills.fixture.ts
│   ├── listings.fixture.ts
│   └── users.fixture.ts
└── seeders/
    ├── agent.seeder.ts
    ├── agency.seeder.ts
    ├── skill.seeder.ts
    ├── listing.seeder.ts
    └── user.seeder.ts
```

**Entry point (`seed.command.ts`)**:
- Usa `NestFactory.createApplicationContext(SeedModule)` (standalone, sem HTTP).
- Parseia argv via `process.argv.slice(2)` com checagem manual de `--only=<name>` e `--clear` (sem nova dependência — padrão minimalista).
- Chama os seeders na ordem: users → skills → agents → agencies → listings (respeita dependências de FK).

**Adicionar em `package.json` scripts**:
```json
"seed": "bun run src/server/shared/seed/seed.command.ts"
```

### Conteúdo dos fixtures

**Agents (5):**
- `Web Research` — Sonnet, tool `webSearch`
- `Code Reviewer` — Opus, tools `readFile` + `grep`
- `Email Writer` — Haiku, prompt tom profissional
- `Data Analyst` — Opus, tool `fileSystem`
- `Creative Writer` — Sonnet

**Agencies (2):**
- `Product Research Pipeline` — Web Research → Data Analyst
- `Content Workflow` — Creative Writer → Email Writer

**Skills (3–4):**
- `Tone Professional`
- `Output JSON`
- `Summary Formatter`
- `Tech Persona`

**Marketplace Listings (5–8):**
- Embalar os agentes e agências acima como `LilkaPackage` via `PublishPackageUseCase`.
- Variar: free vs paid, categorias (`research`, `dev-tools`, `communication`, `creative`), descrições realistas, tags.

**Users (1–2):**
- `Lilka Demo Seller` — `UserProfileEntity` placeholder, referenciado como `sellerProfileId` em todos os listings.

### Invariantes obrigatórios

1. **Idempotência**: cada seeder checa existência por slug/nome canônico; skip se presente. Rodar `bun run seed` N vezes produz sempre o mesmo estado.
2. **Use-cases, não SQL raw**: passar por `CreateAgentUseCase`, `CreateAgencyUseCase`, `PublishPackageUseCase` etc. Garante validações de domain.
3. **Flags CLI**:
   - `bun run seed` — roda tudo
   - `bun run seed --only=marketplace` — só listings
   - `bun run seed --clear` — limpa antes de re-seedar
4. **Seller profile único** referenciado por todos os listings.

### Gates

- `bun run seed` → sucesso.
- `bun run seed` segunda vez → zero duplicatas (verificar counts de entities).
- Playwright smoke test navegando Chat → Cowork → Code → Console → Marketplace com dados visíveis.

---

## Fase 2 — Polish visual

### Commit 2.A — Cowork sidebar Lilka-ify

**Local:** `src/client/lilka/features/cowork/components/...` (nome do arquivo a confirmar durante implementação — provavelmente `CoworkSidebar.tsx`).

**Mudanças:**
- Design tokens: trocar `bg-gray-*`/`text-gray-*` por `bg-surface`, `text-on-surface`, `border-outline-variant`.
- Glassmorphism: `backdrop-blur` + `bg-surface/80` consistente com TopBar.
- Ícones: `lucide-react` — `Star` (Favoritos), `MapPin` (Locations), `Tag` (Tags), `Sparkles` (Smart Folders).
- Interações: hover com `transition: var(--transition-base)`; active `scale(0.97)` (pattern existente).
- Section headers: `text-xs uppercase tracking-wide text-on-surface-variant`.
- Selected item: `bg-primary/10 text-primary` + borda lateral 2px.

**Invariante:** estrutura (Favoritos → Locations → Tags → Smart Folders), ordem e hierarquia permanecem. Muda apenas look-and-feel.

**Gate:** typecheck + lint + visual inspection em dev server.

### Commit 2.B — Empty states consistentes

**Passo 1 — resolver o componente canônico.** O diretório `components/molecules/EmptyState/` foi deletado no WIP. Precisa verificar durante implementação se foi movido para uma feature ou se deve ser recriado em `components/ui/empty-state.tsx` (seguindo o padrão shadcn preferido pelo audit).

**Passo 2 — aplicar em 3 lugares:**
- Console: `AgentsView`, `AgenciesView` (quando sem dados)
- Marketplace: trocar o texto "Nenhum listing encontrado" atual por EmptyState visual
- Cowork: pastas vazias (se a lib atual não cobre já)

**Pattern do componente:**
```tsx
<EmptyState
  icon={Bot}              // varia por contexto
  title="Nenhum agente ainda"
  description="Crie seu primeiro agente ou explore o marketplace."
  actions={[
    { label: "Criar agente", variant: "primary", onClick: ... },
    { label: "Browse marketplace →", variant: "secondary", onClick: ... },
  ]}
/>
```

Ícones por contexto: `Bot` (agents), `Network` (agencies), `Store` (marketplace), `Folder` (cowork).

**Gate:** typecheck + lint + Playwright captura de screenshots dos 3 empty states.

---

## Fase 3 — ADR + diferenciação visual

### Commit 3 — `docs/adr/` + ajustes finos

**3a. ADR-0001 — "Cowork e Code são telas distintas"**

Local: `docs/adr/0001-cowork-vs-code-separados.md`.

Conteúdo:
- **Status**: Accepted (2026-04-23)
- **Context**: ambas telas manipulam arquivos; audit levantou a questão.
- **Decision**: manter separadas.
- **Rationale**:
  - Públicos: Cowork para não-dev (Finder + Scout); Code para dev (IDE + terminal + LSP).
  - Mental models: browse/scan vs edit/run.
  - Features diferenciadas: Scout/Smart Folders (Cowork) vs Terminal/LSP/Git (Code).
  - Roadmap divergente: E1 Scout scheduler evolui Cowork; LSP richer evolui Code.
- **Consequences**:
  - Positivo: cada tela otimizada para seu uso.
  - Negativo: duas superfícies de manutenção; overlap de leitura de arquivos (resolvível via shared hook `useFileSystem` se emergir dor real).
- **Alternatives considered**: Unificar em Code (perde não-dev); Unificar em Cowork (perde ferramentas dev).

**3b. Diferenciação visual final**
- Cowork TopBar/header: headline reforçando propósito ("Organize e descubra arquivos"); chip com total de arquivos/smart folders.
- Code TopBar/header: headline orientado a workspace ativo + branch git atual.

Objetivo: ajudar o usuário a entender *pra que serve cada aba* sem precisar ler docs.

**3c. Atualizar `docs/TODO.md`**
- Adicionar seção "Resolvido na wave 2026-04-23".
- Remover o ponto "Refactor de MessagesModule e PackagesModule" (feito na Fase 0).
- Deixar claro que E1/E2/E3 seguem no backlog, fora de escopo.

**Gate:** typecheck + lint (se código tocado) + revisão do ADR pelo usuário.

---

## Estrutura final de commits

```
0.A refactor(isolation): contracts + adapters + snapshot types em 8 módulos
0.B chore(cleanup): remove molecules/ui não usados + dead deps
0.C chore(tooling): knip + ts-prune + depcruise + bunfig
1   feat(seed): demo-ready seed script (agents, agencies, skills, listings)
2.A feat(cowork): sidebar com identidade visual Lilka
2.B feat(empty-states): componente EmptyState consistente em Console/Marketplace/Cowork
3   docs(adr): ADR-0001 Cowork vs Code + diferenciação visual de headers
```

---

## Validação end-to-end

**Smoke test Playwright (após Fase 1 e após Fase 2.B):**
1. Navega Chat → envia mensagem → reload → mensagem persiste.
2. Navega Cowork → sidebar renderiza com tokens Lilka, Scout/Smart Folders visíveis.
3. Navega Code → editor abre, terminal funciona.
4. Navega Console → vê agentes seedados (não empty state).
5. Navega Marketplace → vê listings seedados (não empty state).

**Matriz de gates:**

| Fase | Comando de validação |
|---|---|
| 0.A | `bun run typecheck && bun run test:lilka:unit && bun run test:marketplace:unit` |
| 0.B | Acima + `grep -r "dnd-kit\|allotment\|ai-sdk-provider-opencode" src/` → zero |
| 0.C | Acima + `bun run check:knip && bun run check:deadcode && bun run check:depcruise` |
| 1 | Acima + `bun run seed` (2x, contar entities) + smoke Playwright |
| 2.A | Typecheck + lint + visual inspection dev server |
| 2.B | Acima + Playwright screenshots dos 3 empty states |
| 3 | Typecheck + lint + revisão ADR pelo usuário |

---

## Fora de escopo (backlog mantido)

- **E1** — Scout background scheduler (`docs/TODO.md`)
- **E2** — Attachments multimodal ao AI (`docs/TODO.md`)
- **E3** — Stripe checkout + webhook (`docs/TODO.md`)
- Refactor de loose functions em `server/shared/common/utils/*.util.ts` (pré-existente, não crítico)
- Migração do test runner pra Jest+SWC (spec menciona, opcional)
