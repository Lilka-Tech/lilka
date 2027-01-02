# Plano de Execução — Reescrita Completa do Website Lilka (`website-rewrite`)

- **Slug:** `website-rewrite`
- **Base:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/website-rewrite/profiling.md) (aprovado pelo usuário)
- **Objetivo:** reescrever todo o website `lilka.tech` ([src/client/website/](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website)) e adicionar suporte bilíngue à API de Papers ([src/server/api/papers/](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers)) em arquitetura **EN padrão + PT-BR (`/pt/...`)**, sob o sistema visual flat v1, com narrativa progressiva centrada em **transparência sem mágica → processo como regra → harness compartilhado e agnóstico → camadas secundárias em abas**, prints reais 2× corrigidos e remoção completa do legado.

---

## 1. Decisões Arquiteturais e Invariantes

### 1.1 Roteamento Bilíngue e SEO (`src/client/website/i18n/routing.ts` + `seo.ts`)
- **`EN` na raiz:** `/`, `/company`, `/security`, `/papers`, `/papers/:slug`, `/contributors` (alias `/lilka` aponta para canônico `/`).
- **`PT-BR` com prefixo `/pt`:** `/pt`, `/pt/company`, `/pt/security`, `/pt/papers`, `/pt/papers/:slug`, `/pt/contributors` (alias `/pt/lilka` aponta para canônico `/pt`).
- **Páginas legais e CLA somente `EN` (versão oficial prevalecente):** `/privacy`, `/retention`, `/terms`, `/contribute`, `/cla` (`noindex` canônico para `/contribute`), renderizadas no shell flat v1 unificado.
- **Metadados dinâmicos (`seo.ts`):** `<html lang>`, `<link rel="canonical">`, `<link rel="alternate" hreflang="en|pt-BR|x-default">` apenas em rotas bilíngues, `og:locale`, `og:locale:alternate`, JSON-LD (`SoftwareApplication`, `Organization`, `WebSite`) e `noindex, follow` mantido em `/papers`, `/pt/papers`, `/papers/:slug`, `/pt/papers/:slug` e `/cla`.
- [index.html](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/index.html) atualizado para padrão `en` na raiz; [sitemap.xml](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/sitemap.xml) listando todas as rotas indexáveis `EN` + `PT-BR` (sem `/papers` e sem `/cla`).

### 1.2 Arquitetura de Copy Tipada (`EN` + `PT-BR` com Paridade Estática)
- Criar `src/client/website/copy/types.ts` definindo o contrato único `SiteCopy` (`nav`, `footer`, `landing`, `company`, `security`, `contributors`, `papersUi`, `downloadModal`, `legalBanner`).
- Criar `src/client/website/copy/site.en.ts` e `src/client/website/copy/site.pt.ts` satisfazendo `SiteCopy`, garantindo paridade estática via TypeScript e impedindo drift entre idiomas.
- Remover os antigos [landing.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/landing.pt.ts), [company.en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/company.en.ts) e [run-ledger.generated.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/run-ledger.generated.ts).

### 1.3 Arquitetura da Landing Page (7 Seções Progressivas sem Redundância)

| # | Âncora | Papel na narrativa | Conteúdo e visual |
| --- | --- | --- | --- |
| 01 | `#hero` | **Transparência total, sem mágica** | Headline e subtítulo diretos (`UI = Files on disk`), badge `Developer Preview`, 1 CTA primário `#CBD500` (`Download Lilka`) + CTA secundário (`See how Lines work`), 3 sinais curtos e print real 2× povoado do Hero. |
| 02 | `#process` | **Processo como regra (vs chat solto e AI slop)** | Por que chats soltos falham nos 10% finais em linguagem direta de engenharia (sem depender dos termos literais "Regra dos 90%" ou "Processo Kafka" no Hero); como `Lines`, `Stations`, `send_task`, `quality_gate` e `human_gate` substituem conversa caótica de bots; tabela comparativa curta (4 eixos sem repetição). |
| 03 | `#lines` | **Lines na prática (2 fluxos reais)** | Switcher acessível (`role="tablist"`) com **Feature Delivery (`Quality Gate` + `Human Gate`)** e **PR Review & Security Audit**, arco de retorno `send_task`, nota de 1 linha indicando que Lines servem para qualquer domínio (sem aba deslocada de vídeo) + print real do Workflow populado. |
| 04 | `#harness` | **Harness compartilhado e agnóstico** | `.agents/` e `~/.agents/` versionados em Git (`Subproject > Project > User`), Hook Packs em TypeScript, ACLs explícitas e `execute_tools` (menção enxuta a Code Mode; discovery `search_tools`/`list_tools` apenas como detalhe auxiliar, nunca protagonista), independência de agente/provedor (APIs, OAuth, ACP, modelos locais, `Lilka Free`) + prints reais de Hooks (100% EN, sem clipping) e Git Diff (sem `Session unavailable`). |
| 05 | `#workspace` | **Além do núcleo (4 abas progressivas)** | `role="tablist"` acessível por teclado revelando o restante do app com 1 print real e copy curto por aba: **(1) Workspace & CLI** (chat rico com diffs/checklists/A2UI/`settled`, Side Chats/Subagents System 2 + System 1, Monaco/documentos, Git Diff, terminais PTY, Work Browser com WebMCP/autofill, CLI `lilka run\|chat\|serve\|doctor`); **(2) Memory & Knowledge** (memória `USER` vs `PROJECT` + `lilka-hooks`, Knowledge Labs FTS5 + `sqlite-vec` + grafo + Project Index + citações + aprovação humana, Sub-Lines/paralelismo/`human_gate`); **(3) Models, ACP & Costs** (47 provedores + `Lilka Free`, 10 slots de capacidade por agente, OAuth multi-conta + ACP multi-instância + política `429`, Vault Providers 1Password CLI + Touch ID, Usage & Subscriptions, Triggers, Improvements e Marketplace); **(4) Desktop Extras (macOS)** (rotulado como extras opcionais macOS: Transcribe, Annotate, Meetings e Handoff via `open-computer-use` MCP + kill-switch `<20ms`). |
| 06 | `#research` | **Papers e tese de engenharia** | Faixa editorial discreta apontando para os 2 papers em `/papers` (`/pt/papers`), sem publicar números de benchmark pendentes (`Benchmarks in progress`). |
| 07 | `#download` | **Developer Preview honesto** | `Developer Preview · v0.2.0`, Elastic License 2.0, local-first, downloads macOS/Windows/Linux + `DownloadDialog` bilíngue. |

### 1.4 Suporte Bilíngue em `api_paper` (Sem Quebrar Slugs Existentes)
- Evoluir [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts) com colunas aditivas `locale` (`'en' | 'pt-BR'`, default `'pt-BR'` para preservar linhas existentes) e `translationKey` (`varchar(140)`, nullable ou preenchido via migration/seed).
- Preservar `UQ_api_paper_slug` e criar índice único composto `(translationKey, locale)` para parear traduções sem quebrar `GET/PATCH/DELETE /v1/papers/:slug`.
- Nova migration Postgres `1730000003300-PapersLocaleSupport.ts` registrada em [migrations.registry.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations.registry.ts).
- `GET /v1/papers?locale=en|pt-BR` filtra pelo idioma solicitado; `GET /v1/papers/:slug` retorna `locale`, `translationKey` e `alternateLocales: Array<{ locale, slug }>` para troca direta de idioma (`/papers/harness-as-a-model-multiplier` ↔ `/pt/papers/harness-como-multiplicador-de-modelos`).
- Seed idempotente ([initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) + [paper-seed.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/paper-seed.service.ts)) semeia os 2 papers em `EN` (`harness-as-a-model-multiplier`, `processes-and-people-in-the-ai-era`), preserva os 2 em `PT-BR` pareados por `translationKey` e faz backfill seguro de `locale`/`translationKey` em registros existentes sem sobrescrever edições locais.

### 1.5 Invariantes de Marca, Qualidade e Convivência
- **Sistema visual flat v1:** `#000000`, `#111111`, `#CBD500`, `#386641`, `#F2F2F2`, `#8A8A8A`, `#1F1F1F`, `#E05252`, `Oswald` + `DM Sans` + `DM Mono` offline, raio `4px`, no máximo 1 CTA preenchido em `#CBD500` por dobra, zero 3D/glass/AI slop, zero árvore ASCII `.agents/`.
- **Guardrails de copy:** zero `call_tool`, zero `v1.0`, zero `Agências`/`Katec`, zero travessões (`—`/`–`) no copy da LP, zero claims definitivos de benchmark enquanto [pareto-thesis-report.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-robustness-plan/pareto-thesis-report.md) seguir `PARTIALLY_PROVEN`.
- **Padrões Web Modernos:** semântica HTML5, `role="tablist"`/`tab`/`tabpanel` com navegação por setas, `<dialog>` nativo, `fetchPriority="high"` somente na imagem LCP do Hero, `loading="lazy"` nas demais, `width`/`height` explícitos, `prefers-reduced-motion`, contraste WCAG AA `>= 4.5:1`.
- **Convivência com frente paralela de logo real:** manter [LandingBrand.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LandingBrand.tsx) desacoplado e **não** modificar `src/assets/brand/`.

---

## 2. Fases de Execução

### Fase 0 — Remoção de Legado, Fundação Bilíngue (`i18n`/SEO) e Shell Unificado
- **Objetivo:** eliminar todo o código/mídia legado acoplado ao build, estabelecer o roteamento bilíngue com `hreflang` e unificar o header/footer flat v1.
- **Arquivos impactados:**
  - Remover: `src/client/website/landing.css`, `src/client/website/copy/run-ledger.generated.ts`, `src/client/website/public/assets/tours/`, `src/client/website/public/assets/diagrams/`, `src/client/website/public/assets/motion/`, `src/client/website/public/assets/hero-water-blocks.svg`, `src/infrastructure/repo/scripts/website/tours/`, `src/infrastructure/repo/scripts/website/render-motion.mjs`.
  - Atualizar: [package.json](file:///Users/caleul/Documents/Work/Projects/lilka/package.json), [knip.json](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/configs/knip.json), [quality-baseline.json](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/quality-baseline.json), [src/infrastructure/repo/README.md](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/README.md), [capture.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/screenshots/capture.mjs) (inline `sleep`), [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs), [App.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/App.tsx), [seo.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/seo.ts), [index.html](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/index.html), [sitemap.xml](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/sitemap.xml), [SiteHeader.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteHeader.tsx), [SiteFooter.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteFooter.tsx).
  - Criar: `src/client/website/i18n/routing.ts`.
  - Consolidar/remover shells divergentes: `PapersHeader.tsx` e wrappers `LegalHeader`/`LegalFooter`.
- **Abordagem técnica:**
  - Limpar referências a `tours`, `run-ledger` e `render-motion` em `package.json`, `knip.json`, `quality-baseline.json` e `check-bundle.mjs`.
  - Implementar resolução tipada de locale/rota (`resolveRoute`, `localizePath`, `switchLocalePath`, `getHreflangAlternates`) em `i18n/routing.ts`.
  - Remover `import './landing.css'` de `App.tsx` e unificar navegação, switcher `EN | PT`, drawer mobile e rodapé `Developer Preview · v0.2.0` em `SiteHeader`/`SiteFooter`.
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint`, `knip --config src/infrastructure/repo/configs/knip.json`.
  - `bun run test:website` com `seo.test.ts` cobrindo `EN`, `/pt/...`, `hreflang`, canônicos e `noindex`.
  - `bun run build:website && node src/infrastructure/repo/scripts/website/check-bundle.mjs` sem referências a `tours/`.

---

### Fase 1 — Suporte Bilíngue no Módulo de Papers (`src/server/api/papers/`)
- **Objetivo:** permitir servir, filtrar e alternar papers em `EN` e `PT-BR` preservando slugs e edições existentes no banco.
- **Arquivos impactados:**
  - [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts)
  - [paper.commands.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/dtos/paper.commands.ts)
  - `src/server/api/papers/domain/repositories/paper.repository.ts`
  - [typeorm-paper.repository.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/adapters/typeorm-paper.repository.ts)
  - [paper.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/services/paper.service.ts)
  - [papers.controller.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/inbound/controllers/papers.controller.ts)
  - [initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) e [paper-seed.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/paper-seed.service.ts)
  - Nova migration: `src/server/api/database/migrations/1730000003300-PapersLocaleSupport.ts`
  - [migrations.registry.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations.registry.ts)
- **Abordagem técnica:**
  - Adicionar `locale` (`'en' | 'pt-BR'`, default `'pt-BR'`) e `translationKey` (`varchar(140)`, nullable) com índice único composto `(translationKey, locale)` em `api_paper` e manter `UQ_api_paper_slug`.
  - Respeitar `dependency-cruiser`: `domain/` não importa `inbound/` nem `outbound/`; seed permanece em `outbound/seed/`.
  - `GET /v1/papers?locale=en|pt-BR` filtra pelo idioma; `GET /v1/papers/:slug` inclui `locale`, `translationKey` e `alternateLocales`.
  - Traduzir integralmente os 2 papers iniciais para `EN` (`harness-as-a-model-multiplier`, `processes-and-people-in-the-ai-era`), mantendo os 2 em `PT-BR` e realizando backfill idempotente de `locale`/`translationKey` sem sobrescrever edições manuais.
- **Critérios de validação:**
  - `bun --config=src/infrastructure/repo/configs/bunfig.toml test test/unit/server/api/papers/paper.service.test.ts test/integration/server/api/papers-api.integration.test.ts` (cobrindo filtro `locale`, `alternateLocales`, backfill e seed idempotente).
  - `bun run typecheck`, `bun run lint`, `depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs`.

---

### Fase 2 — Copy Bilíngue (`EN` + `PT-BR`) e Reescrita da Landing Page
- **Objetivo:** substituir o texto repetitivo pela nova narrativa progressiva bilíngue de 7 seções, corrigindo todas as imprecisões técnicas e revelando o restante do app em abas enxutas.
- **Arquivos impactados:**
  - Criar: `src/client/website/copy/types.ts`, `src/client/website/copy/site.en.ts`, `src/client/website/copy/site.pt.ts`, `src/client/website/components/BeyondCoreSection.tsx`.
  - Remover: `src/client/website/copy/landing.pt.ts`, `src/client/website/copy/company.en.ts`.
  - Atualizar: [LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx), [LineUseCasesSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LineUseCasesSection.tsx), [LandingVisuals.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LandingVisuals.tsx), [DownloadDialog.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/DownloadDialog.tsx), [lilka-landing.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/lilka-landing.css).
- **Abordagem técnica:**
  - Estruturar `LandingPage` nas 7 seções (`#hero`, `#process`, `#lines`, `#harness`, `#workspace`, `#research`, `#download`).
  - `LineUseCasesSection` com 2 fluxos reais de engenharia (`Feature Delivery` com `Quality Gate` + `Human Gate`, e `PR Review & Security Audit`) + nota de 1 linha de aplicabilidade multi-domínio.
  - `BeyondCoreSection` com 4 abas acessíveis por teclado (`role="tablist"`/`tab`/`tabpanel`, setas, `Home`/`End`): *Workspace & CLI*, *Memory & Knowledge*, *Models, ACP & Costs*, *Desktop Extras (macOS)*.
  - Revisar `lilka-landing.css` removendo regras mortas e eliminando avisos de `noDescendingSpecificity`.
  - Passar `locale` e copy tipado para `DownloadDialog` (`Developer Preview · v0.2.0`).
- **Critérios de validação:**
  - `bun run typecheck` e `bun run lint` sem erros.
  - Busca estática em `src/client/website/copy/` confirmando `0` ocorrências de `call_tool`, `v1.0`, `Agências`, `Katec`, `—` e `–`.

---

### Fase 3 — Unificação e Reescrita das Páginas Secundárias
- **Objetivo:** levar o mesmo nível de clareza editorial, idioma consistente e visual flat v1 para todo o restante do site.
- **Arquivos impactados:**
  - [CompanyPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/CompanyPage.tsx) (`EN` + `PT-BR`, institucional enxuta da Lilka Tech alinhada ao produto, sem pitch de consultoria).
  - [SecurityPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/SecurityPage.tsx) (`EN` + `PT-BR`, shell flat v1, honesto sobre *Developer Preview*, `execute_tools` e Vault/isolamento de `.env`).
  - [ContributorsPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributorsPage.tsx) (`EN` + `PT-BR`, shell flat v1).
  - [PapersPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PapersPage.tsx), [PaperDetailPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PaperDetailPage.tsx), [PaperBenchmarksSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/PaperBenchmarksSection.tsx), [papers-api.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/lib/papers-api.ts) (consumindo `?locale=en|pt-BR`, formatação de data via `Intl.DateTimeFormat(locale)`, strings localizadas e troca de idioma via `alternateLocales`).
  - [ContributePage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributePage.tsx), [LegalPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LegalPage.tsx) (somente `EN` oficial no shell flat v1 com aviso discreto para visitantes vindos de `/pt`).
  - [legal-content.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/legal-content.tsx) (atualizar linha 443: screenshots reais em vez de *recorded product tours*).
  - [pages.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/pages.css), [contribution.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/contribution.css), [papers.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/papers.css).
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint` e `bun run test:website`.
  - Conferência de que nenhuma página renderiza `logo.png` antigo dentro de `LegalHeader` ou `SiteHeader` legado.

---

### Fase 4 — Demo `harness-engineer` Enriquecido e Novos Prints Reais 2×
- **Objetivo:** substituir os 4 screenshots problemáticos por capturas reais 2× (`1440×900`, `Lilka Dark`, `en`) povoadas, coerentes e sem erros visuais, cobrindo núcleo e abas secundárias.
- **Arquivos impactados:**
  - [demo/repo-files.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/repo-files.mjs)
  - [demo/seed.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/seed.mjs)
  - [screenshots/capture.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/screenshots/capture.mjs)
  - [landing-media.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/landing-media.ts)
  - [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs)
  - Imagens PNG + WebP em `src/client/website/public/images/`.
- **Abordagem técnica:**
  - Enriquecer o seed demo para eliminar áreas vazias e erro `Session unavailable`: conversa/run realista sem depender de ACP autenticado externo, memórias em `.agents/memories/`, 1 Knowledge Lab com fonte indexada, comandos, triggers, hooks 100% em inglês e rota consistente na `Feature Delivery Line` (`Review -> Commit / Plan`, incluindo um `human_gate`).
  - Capturar em `2×` (`PNG` + `WebP`):
    - Núcleo: `hero` (Workspace com Line/run visível e sem chat vazio), `workflow` (`Project Harness › Lines › Workflow` populado), `hooks` (`Console › Hooks` 100% EN, sem clipping no inspetor), `gitDiff` (`Workspace › Git Diff` sem `Session unavailable`).
    - Abas *Beyond the Core*: `workspace` (conversa/editor/terminal ou browser), `knowledge` (`Knowledge Lab` indexado), `modelsUsage` (`Models` ou `Usage & Subscriptions`), `ambient` (`Handoff`/`Ambient` settings ou captura limpa).
  - Inspecionar visualmente **cada** PNG gerado com `read_file` antes de seguir para a Fase 5.
- **Critérios de validação:**
  - Zero ocorrências de `Session unavailable`, zero mistura EN/PT nas tabelas dos prints, zero clipping horizontal e zero contadores zerados enganosos nas telas principais.
  - `bun run build:website && node src/infrastructure/repo/scripts/website/check-bundle.mjs` verde com todos os pares PNG + WebP conferidos.

---

### Fase 5 — Testes Automatizados, Smoke de Deploy, Auditoria Playwright e `findings.md`
- **Objetivo:** validar o site completo ponta a ponta (desktop e mobile, `EN` e `PT-BR`, API de papers real, acessibilidade e saúde do repositório) e registrar evidências finais.
- **Arquivos impactados:**
  - [LandingPage.dom.test.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/LandingPage.dom.test.tsx)
  - [seo.test.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/seo.test.ts)
  - [PapersPage.dom.test.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/PapersPage.dom.test.tsx)
  - `test/unit/client/website/config.test.ts` (se houver ajuste de contrato)
  - [promote-website.sh](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/ci/promote-website.sh) (incluir smoke checks de `/pt`, `/pt/company` e `/pt/security`)
  - Criar: `.agents/work/website-rewrite/findings.md`
- **Abordagem técnica:**
  - Cobrir nos testes DOM: rotas `EN` e `/pt/...`, `hreflang`, switcher de idioma, abas acessíveis (`LineUseCasesSection` e `BeyondCoreSection`), `DownloadDialog`, `Developer Preview`, guardrails de copy (`call_tool`, `v1.0`, `Agências`, `Katec`, `—`/`–`), `prefers-reduced-motion`, 1 `<h1>`, integridade de mídia e ausência de legado.
  - Rodar gates completos:
    - `bun run typecheck`
    - `bun run lint`
    - `bun run test:website`
    - `bun --config=src/infrastructure/repo/configs/bunfig.toml test test/unit/server/api/papers/paper.service.test.ts test/integration/server/api/papers-api.integration.test.ts`
    - `bun run build:website && node src/infrastructure/repo/scripts/website/check-bundle.mjs`
    - `knip --config src/infrastructure/repo/configs/knip.json`
    - `depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs`
    - `bun run src/infrastructure/tooling/check-repo-health.ts`
  - Auditoria real Playwright contra `dist/website` + Platform API `:3001` em `1440×900` e `390×844` (`/`, `/pt`, `/company`, `/pt/company`, `/security`, `/pt/security`, `/papers`, `/pt/papers`, `/privacy`, `/contribute`): validar `0px` overflow horizontal, `0` erros de console, `0` requests externos de fonte, contraste WCAG AA e navegação por teclado nas abas e modal de download.
  - Consolidar walkthrough, métricas e evidências em `.agents/work/website-rewrite/findings.md`.
- **Critérios de validação:**
  - 100% dos gates verdes sem novas violações no ratchet.
  - Auditoria Playwright aprovada em desktop e mobile nos dois idiomas.
  - `findings.md` publicado com evidências verificáveis.

---

## 3. Dependências entre Fases e Gestão de Riscos

```text
Fase 0 (Limpeza de legado + i18n/SEO + Shell unificado)
  ├── Fase 1 (API de Papers bilíngue + migration Postgres)
  └── Fase 2 (Copy EN/PT-BR + Landing Page 7 seções + abas)
        └── Fase 3 (Páginas secundárias + Papers bilíngue + Legais v1)
              └── Fase 4 (Seed harness-engineer enriquecido + Prints 2×)
                    └── Fase 5 (Testes + Deploy smoke + Playwright + findings.md)
```

| Risco concreto | Mitigação |
| --- | --- |
| Quebra do `website-deploy.yml` / `build:website` ao remover `tours/` | Atualizar `package.json`, `check-bundle.mjs`, `knip.json` e `quality-baseline.json` ainda na Fase 0 e rodar `bun run build:website && node src/infrastructure/repo/scripts/website/check-bundle.mjs` imediatamente. |
| Regressão em bancos locais/Postgres já populados de `api_paper` | Migration estritamente aditiva (`locale` default `'pt-BR'`, `translationKey` nullable) + backfill idempotente por `slug` sem sobrescrever edições existentes. |
| Screenshots com `Session unavailable` ou contadores `0` | Seed determinístico sem depender de ACP autenticado externo, com inspeção visual obrigatória de cada PNG na Fase 4 antes de fechar a fase. |
| Conflito com frente paralela de assets vetoriais da logo | Não editar nem sobrescrever `src/assets/brand/`; manter `LandingBrand.tsx` desacoplado. |

---

## 4. Definição de Feito (DoD)

- [ ] Rotas `EN` na raiz e `PT-BR` em `/pt/...` funcionando com switcher no header, `<html lang>`, canônicos e `hreflang`; páginas legais/CLA em `EN` no shell flat v1.
- [ ] Copy tipado (`SiteCopy`) com paridade estática `EN` + `PT-BR` e narrativa progressiva centrada em **transparência sem mágica → processo como regra → harness compartilhado/agnóstico → camadas secundárias em abas**.
- [ ] `0` ocorrências de `call_tool`, `v1.0`, `Agências`, `Katec`, `—`/`–` na LP e `0` claims definitivos de benchmark enquanto `pareto-thesis-report.md` estiver `PARTIALLY_PROVEN`.
- [ ] Legado removido (`public/assets/tours/`, `public/assets/diagrams/`, `public/assets/motion/`, `hero-water-blocks.svg`, `run-ledger.generated.ts`, `scripts/website/tours/`, `render-motion.mjs`, `landing.css`, headers/footers divergentes).
- [ ] Módulo `src/server/api/papers/` suportando `locale` + `translationKey` + `alternateLocales`, migration `1730000003300-PapersLocaleSupport.ts` registrada e 2 papers semeados em `EN` e `PT-BR` sem quebrar slugs existentes.
- [ ] Prints reais 2× (`PNG` + `WebP`) atualizados, povoados, sem `Session unavailable`, sem clipping e inspecionados visualmente.
- [ ] `promote-website.sh` validando `/pt`, `/pt/company` e `/pt/security`.
- [ ] `typecheck`, `lint`, `test:website`, testes unit/integration de papers, `build:website`, `check-bundle.mjs`, `knip`, `depcruise` e `check-repo-health.ts` verdes.
- [ ] Auditoria Playwright limpa em `1440×900` e `390×844` nos dois idiomas (`0px` overflow, `0` erros de console, `0` fontes externas, navegação por teclado OK).
- [ ] Walkthrough e evidências publicados em `.agents/work/website-rewrite/findings.md`.
