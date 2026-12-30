# Findings & Walkthrough — Reescrita do Website Lilka (`website-rewrite`)

- **Slug:** `website-rewrite`
- **Base:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/website-rewrite/profiling.md) · [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/website-rewrite/plan.md)
- **Status:** concluído e validado dentro do escopo (`src/client/website/`, `src/server/api/papers/`, scripts/testes de website e papers).

---

## 1. Resumo das Mudanças por Fase

### Fase 0 — Remoção de legado, roteamento bilíngue e shell flat v1
- Removidos: `landing.css`, `copy/run-ledger.generated.ts`, `copy/landing.pt.ts`, `copy/company.en.ts`, `components/PapersHeader.tsx`, `public/assets/tours/`, `public/assets/diagrams/`, `public/assets/motion/`, `public/assets/hero-water-blocks.svg`, `scripts/website/tours/`, `scripts/website/render-motion.mjs` e 13 PNGs legados não referenciados em `src/client/website/public/images/` (preservado `lilka-icon.png`, mantido pelo trabalho paralelo de marca em `src/assets/brand/`).
- Criado [routing.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/i18n/routing.ts) com resolução tipada de locale/rota (`parseWebsiteRoute`, `localizePath`, `switchLocalePath`, `isBilingualBasePath`).
- Atualizados [seo.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/seo.ts), [index.html](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/index.html) e [sitemap.xml](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/sitemap.xml) para `EN` padrão na raiz, `PT-BR` em `/pt/...`, `hreflang` apenas em rotas bilíngues e `noindex, follow` em `/papers`, `/pt/papers`, detalhes e `/cla`.
- Unificados [SiteHeader.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteHeader.tsx) e [SiteFooter.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteFooter.tsx) no shell flat v1 com switcher `EN / PT`, `aria-current="page"`, drawer mobile e selo `Developer Preview · v0.2.0`.
- Atualizados [package.json](file:///Users/caleul/Documents/Work/Projects/lilka/package.json), [knip.json](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/configs/knip.json), [quality-baseline.json](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/quality-baseline.json) e [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs).

### Fase 1 — Suporte bilíngue na API de Papers
- Evoluída [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts) com `locale` (`'en' | 'pt-BR'`, default `'pt-BR'`) e `translationKey` (nullable), índice único composto `(translationKey, locale)` e preservação de `UQ_api_paper_slug`.
- Criada e registrada [1730000003300-PapersLocaleSupport.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations/1730000003300-PapersLocaleSupport.ts) em [migrations.registry.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations.registry.ts).
- `GET /v1/papers?locale=en|pt-BR` filtra por idioma e `GET /v1/papers/:slug` expõe `alternateLocales` para troca direta de slug entre idiomas.
- Seed idempotente em [initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) e [paper-seed.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/paper-seed.service.ts) com os 2 papers em `EN` e `PT-BR` pareados por `translationKey`.

### Fase 2 e Fase 3 — Copy bilíngue, LP progressiva e páginas secundárias
- Contrato único [types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/types.ts) com paridade estática em [site.en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/site.en.ts) e [site.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/site.pt.ts).
- [LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx) reestruturada em 7 seções (`#hero`, `#process`, `#lines`, `#harness`, `#workspace`, `#research`, `#download`) com [LineUseCasesSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LineUseCasesSection.tsx) (2 fluxos de engenharia) e [BeyondCoreSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/BeyondCoreSection.tsx) (4 abas acessíveis por teclado).
- Páginas secundárias unificadas no shell flat v1: [CompanyPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/CompanyPage.tsx), [SecurityPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/SecurityPage.tsx), [ContributorsPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributorsPage.tsx), [PapersPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PapersPage.tsx), [PaperDetailPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PaperDetailPage.tsx), além de [LegalPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LegalPage.tsx) e [ContributePage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributePage.tsx) em `EN` oficial com aviso discreto quando acessadas via `/pt/*`.
- Atualizado [legal-content.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/legal-content.tsx) para refletir screenshots reais em vez de tours gravados.
- Corrigido o bug de cascata CSS em [lilka-landing.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/lilka-landing.css): o `@container (width < 600px)` da tabela `#process` foi movido para depois de `.lk-compare-table` com `min-width: 0; display: block;`, garantindo empilhamento limpo em mobile.
- Corrigidos 3 erros Biome de acessibilidade (`noNoninteractiveTabindex`) e avisos `useSemanticElements` trocando wrappers `<div role="region" tabIndex={0}>` por `<section aria-labelledby|aria-label>` em [LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx), [PaperDetailPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PaperDetailPage.tsx) e [PaperBenchmarksSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/PaperBenchmarksSection.tsx).
- Atualizado [promote-website.sh](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/ci/promote-website.sh) com smoke checks para `/pt`, `/pt/company`, `/pt/security` e `/pt/contributors`.

### Fase 4 — Demo `harness-engineer` e 8 pares PNG + WebP reais 2×
- Corrigido payload de `knowledgeLabsRouter.addSource` (`projectId`, `sourceType`, `name`) + chamada a `processSource` em [seed.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/seed.mjs).
- Quebradas linhas longas em `guard_destructive_shell.ts` em [repo-files.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/repo-files.mjs).
- Atualizado seletor da captura `workspace` em [capture.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/screenshots/capture.mjs) para acionar `.lk-work-aux-segment[data-view="files"] button`.
- Recaptura fresh (`LILKA_DEMO_FRESH=1 LILKA_DEMO_SKIP_CONVERSATION=1 LILKA_DEMO_ACP=none`, 56s, exit 0) e inspeção visual via `read_file` dos 8 pares:
  - `lilka-lines-current` (Hero): limpo, `5 stations · 2 tasks · 2 running`, `Release Sign-off · Human Gate`.
  - `lilka-workflow-current`: sidebar populada (`Agents 5`, `Lines 1`, `Tasks 2`, `Memories 2`, `Knowledge 1`, `Commands 1`, `Skills 3`, `Hooks 1`, `Tools 319`, `Triggers 1`) e arcos de retorno visíveis.
  - `lilka-hooks-current`: 100% EN, filtro `harness-engineer`, `guard_destructive_shell` selecionado, `BLOCKED` e `match` sem corte (apenas truncamento normal do `import` na largura fixa do inspetor).
  - `lilka-git-diff-current`: diff limpo de `validateTransition` e `test/send-task.test.ts`, zero `Session unavailable`.
  - `lilka-workspace-current`: explorador real do projeto (`.agents [harness]`, `docs`, `src`, `test`, `package.json`, `README.md`, `tsconfig.json`).
  - `lilka-knowledge-current`: `Harness Architecture` com `2 sources` (`docs/routing.md`, `docs/acl-policy.md`).
  - `lilka-models-current`: catálogo `Generation 23`, `Lilka Free (2/22 active)`, `KILO GATEWAY (16)`.
  - `lilka-ambient-current`: `Settings › Handoff` limpo (`LLM Planner + Visual Grounder Ready`). Observação menor do app desktop real (fora do escopo do site): o toggle `Ativar atalhos globais` ainda aparece em PT na borda inferior mesmo com `lilka:lang=en`.

---

## 2. Matriz de Rotas Bilíngues

| Rota EN | Rota PT-BR | Indexação / `hreflang` |
| --- | --- | --- |
| `/` (alias `/lilka`) | `/pt` (alias `/pt/lilka`) | Indexável, `hreflang` `en` / `pt-BR` / `x-default` |
| `/company` | `/pt/company` | Indexável, `hreflang` |
| `/security` | `/pt/security` | Indexável, `hreflang` |
| `/contributors` | `/pt/contributors` | Indexável, `hreflang` |
| `/papers` | `/pt/papers` | `noindex, follow`, fora do `sitemap.xml` |
| `/papers/harness-as-a-model-multiplier` | `/pt/papers/harness-como-multiplicador-de-modelos` | `noindex, follow`, troca direta via `alternateLocales` |
| `/papers/processes-and-people-in-the-ai-era` | `/pt/papers/processos-e-pessoas-na-era-da-ia` | `noindex, follow`, troca direta via `alternateLocales` |
| `/privacy`, `/retention`, `/terms`, `/contribute`, `/cla` | — (somente EN oficial; `/pt/*` exibe aviso discreto) | Sem `hreflang`; `/cla` `noindex` canônico para `/contribute` |

---

## 3. Verificações e Gates

| Gate | Resultado | Observação |
| --- | --- | --- |
| `biome check` (67 arquivos website/papers/scripts/testes) | **exit 0** | `0` erros, `9` avisos pré-existentes (`SiteHeader` `role="group"`, nomes de env vars em `demo/instance.mjs` e headers em `sync-contributors.mjs`). |
| `bun run typecheck` | **exit 0** | `tsc --noEmit` sem erros. |
| `bun run test:website` | **exit 0** | **26 pass, 0 fail, 260 expect()** em 7 arquivos. |
| Papers unit + SQLite integration | **exit 0** | **6 pass, 0 fail, 40 expect()** em 2 arquivos. |
| `bun run build:website && check-bundle.mjs` | **exit 0** | Build em `1.19s`; `check-bundle.mjs` confirmou HTML, SEO bilíngue, legais, fontes offline e os 8 pares de screenshots. |
| Guardrails estáticos de copy (`src/client/website/copy/`) | **0 ocorrências** | Zero `call_tool`, `v1.0`, `Agências`, `Agência`, `Katec`, `—`, `–`, `├──`, `└──`. |
| `depcruise src --config ...` | **exit 0** | `0` violações (3.393 módulos, 14.836 dependências). |
| `bun run lint` (repo inteiro, 4.799 arquivos) | exit 1 (fora do escopo) | `4` erros de formatação exclusivamente em arquivos de sessões paralelas (`agency-orchestration-operational.ts`, `dotagents-step-tools.data.ts`, `benchmark-infra.test.ts`, `task-step-traversal.service.test.ts`). Zero erros nos arquivos desta tarefa. |
| `knip` (repo inteiro) | exit 1 (pré-existente) | Apenas `@napi-rs/canvas` (`package.json:170`), dependência opcional pré-existente de `pdfjs-dist`. |
| `check-repo-health.ts` | exit 1 (ratchet) | React Doctor **100/100** (0 erros), NestJS Doctor **95/100** (Excelente), Fallow **67.2 < 67.4**. Dos 24 diagnósticos adicionados em `reports/quality/current.json`, 17 são de arquivos paralelos em `src/server/lilka/*`/`src/server/shared/*` e 7 de arquivos desta tarefa (complexidade moderada/alta em `PaperDetailPage.tsx`, `PapersPage.tsx`, `routing.ts`, `capture.mjs`, `paper.service.ts`, `paper-seed.service.ts` e `async` sem `await` em `typeorm-paper.repository.ts`). Nenhum foi alterado fora do plano. |

---

## 4. Auditoria Live Playwright (`dist/website` + Platform API isolada em `:3001`)

- Script temporário executado contra `dist/website` (fallback SPA) e `src/server/api/main.ts` com SQLite descartável em scratch dir; ambos os processos e o DB temporário foram encerrados/removidos ao final.
- **24/24 validações de rota aprovadas** (`/`, `/pt`, `/company`, `/pt/company`, `/security`, `/pt/security`, `/contributors`, `/pt/contributors`, `/papers`, `/pt/papers`, `/privacy`, `/contribute` em `1440×900` e `390×844`):
  - `overflow`: `0` em todas as 24 combinações.
  - `h1Count`: `1` em todas as 24 combinações.
  - `htmlLang`: `en` nas rotas raiz/legais e `pt-BR` nas rotas `/pt/*`.
  - `externalFonts`: `0`.
  - `consoleErrors`: `0`.
  - `pageErrors`: `0`.
  - `brokenVisibleImgs`: `0` (5/5 imagens visíveis carregadas em `/` e `/pt`, desktop e mobile).
- **Fluxos interativos validados:**
  - Navegação por teclado em `#lines` (`ArrowRight` e `Home`) e `#workspace` (`ArrowRight`, `End`, `ArrowLeft`, `Home`).
  - Modal nativo `<dialog>` de downloads: abriu e fechou via `Escape`.
  - Switcher de idioma na landing: `/` → `/pt` → `/`.
  - Switcher de idioma no detalhe do paper: `/papers/harness-as-a-model-multiplier` → `/pt/papers/harness-como-multiplicador-de-modelos` com título carregado (`"Harness como multiplicador de modelos: transformando processo em regra"`).
- Inspeção visual das capturas `en-desktop.png`, `pt-desktop.png`, `en-mobile.png`, `pt-mobile.png`, `en-harness-desktop.png` e `en-workspace-desktop.png`: tabela `#process` empilhada corretamente em cards no mobile, prints de Hooks, Git Diff e Workspace nítidos no desktop, contraste flat v1 consistente.

---

## 5. Isolamento de Escopo

Mantidos intocados e fora do commit desta tarefa:
- `.agents/skills/*`
- `.agents/work/evals-platform/`
- `screenshots/`
- `src/assets/brand/`
- `src/server/lilka/*` e `src/server/shared/*`
- `test/unit/benchmarks/*` e `test/unit/server/lilka/*`
