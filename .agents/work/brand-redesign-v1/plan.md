# Plano de Execução — Redesign de Marca, App Minimalista e Nova Landing Page (`Lilka v1`)

- **Slug:** `brand-redesign-v1`
- **Referência de Marca (Google Doc):** [Lilka — Definição de Marca & Sistema Visual (v1)](https://docs.google.com/document/d/1cGTyld_efQSGFeR0WFmkHcpqQnxZb8BuMUWVhqGQOgE/edit?usp=drivesdk)
- **Referência Visual (Stitch — 19 telas):** [Lilka — Brand, LP & Minimalist App (v1)](https://stitch.withgoogle.com/projects/1644059434180584599) (`assets/5377698542701892769`)
- **Base Empírica Atual:** 51 screenshots reais em [`screenshots/lilka-audit/manifest.json`](../../../screenshots/lilka-audit/manifest.json)

---

## 1. Contexto Técnico (Levantamento do Repositório)

O aplicativo desktop e o site `lilka.tech` vivem no mesmo monorepo, compartilhando scripts de validação, build e captura automatizada de screenshots:

- **App Desktop (`src/client/lilka/`):**
  - Fonte única de tokens: `src/client/lilka/globals.css` (`:root` + `.dark` + ponte Tailwind + utilitários `.lk-*`). Atualmente `.dark` usa superfície azulada (`#05070b`), acento azul (`#5b9bd8`), `backdrop-filter: blur(20px)`, sombras em 4 níveis (`--lk-sh-1..4`), raios `6–16px` e fonte `Inter`.
  - Fontes locais offline: `src/assets/fonts/` (`Inter.ttf`, `IBMPlexMono-*.woff2`).
  - Marca: `src/assets/brand/` (`icon.png`, `logo.png`), `src/client/lilka/components/atoms/Icon/customIcons/Logo.tsx`.
  - Shell e navegação: `src/client/lilka/layouts/` (`AppShell`, `AppModeRail`, `ConsoleSidebar`, `WorkspaceSidebar`, `ElectronTitlebar`).
  - Features alvo: `features/console/` (`AiView`, `IntelligenceCatalogView`, `ToolsView`, `HooksView`, `MarketView`, `AgentsView`, `AgenciesView`), `features/projects/` (`ProjectsPage`, `ProjectsListLayout`, `ProjectAgenciesPage`, `AgencyTasksPanel`, `harness/*`, `views/*`), `features/chat/`, `features/home/`, `features/memories/`, `features/usage/`, `features/settings/`, `features/appearance/`.
  - Internacionalização: `src/client/lilka/i18n/{en,pt,es}.ts`.
- **Website (`src/client/website/`):**
  - Páginas e copy: `LandingPage.tsx`, `copy/landing.pt.ts`, `globals.css`, `lilka-landing.css`, `pages.css`, `landing-media.ts`, `components/{LandingBrand,LandingVisuals,LineUseCasesSection,WebsiteBackground,SiteHeader,SiteFooter,DownloadDialog}.tsx`.
  - Pipeline de screenshots reais: `src/infrastructure/repo/scripts/website/demo/seed.mjs` e `src/infrastructure/repo/scripts/website/screenshots/capture.mjs` (captura 2x em `1440×900` direto da UI real para `src/client/website/public/images/`).
- **Gates de Validação Existentes (`package.json`):**
  - `bun run typecheck` · `bun run lint` · `bun run test:client` · `bun run test:website` · `bun run test:e2e:smoke` · `node src/infrastructure/repo/scripts/website/check-bundle.mjs`.

---

## 2. Invariantes de Design (Aplicáveis a Todas as Fases)

1. **Paleta canônica flat:** `#000000` (canvas), `#111111` (superfície), `#1F1F1F` / `#262626` (hairlines `1px`), `#CBD500` (acento único; texto sobre ela sempre `#000000` ou `#386641`), `#386641` (verde-musgo operacional), `#F2F2F2` (tinta primária), `#8A8A8A` (secundária), `#E05252` (erro real).
2. **Tipografia offline:** `Oswald` (display, cabeçalhos, KPIs), `DM Sans` (corpo, navegação, controles, tabelas), `IBM Plex Mono` / `DM Mono` (caminhos, eventos, diffs, tokens).
3. **Anti-AI Slop:** zero glassmorphism/blur decorativo, zero 3D/sombras pesadas, raio técnico `4px`, no máximo 1 CTA preenchido em `#CBD500` por tela, zero botões duplicados, zero muros de cards aninhados.
4. **Marca e dados reais:** tudo é **Lilka** (zero menções a marcas antigas); projetos de exemplo em demonstrações e prints do site usam `harness-engineer`; sem inventar features inexistentes no app; sem árvore de pastas `.agents/` na UI da landing page.

---

## 3. Fases de Execução (Pronto para Modo Orchestrator)

### Fase 0 — Fundação de Marca, Fontes Offline e Design Tokens
- **Objetivo:** estabelecer o novo sistema visual na raiz do app e do website com o menor blast radius possível antes de refatorar telas individuais.
- **Abordagem técnica:**
  - Empacotar fontes OFL **Oswald** (500/600/700) e **DM Sans** (400/500/600) em `src/assets/fonts/` e `src/client/website/public/assets/fonts/` (mantendo `IBM Plex Mono` / `DM Mono`, 100% offline).
  - Atualizar os ativos de marca (`src/assets/brand/`, `Logo.tsx`, `LandingBrand.tsx`) para o monograma `lk` flat (`#386641` sobre `#CBD500` + variantes oficiais) e wordmark `lilka` flat sem efeitos 3D/sombras.
  - Reescrever os tokens em `src/client/lilka/globals.css` (`.dark`, utilitários `.lk-btn`, `.lk-chip`, `.lk-dot`, ponte Tailwind, raios `--lk-r-*` para `4px`, `--lk-ff-display: "Oswald"`, `--lk-ff: "DM Sans"`, `--lk-on-accent: #000000`, desativação de `backdrop-filter` glass e sombras `--lk-sh-*` pesadas) e alinhar `src/client/website/globals.css`.
  - Adaptar `:root` (tema claro) à nova paleta (`#F2F2F2` / `#FFFFFF` / `#000000` / `#386641` / `#CBD500`) sem contraste quebrado.
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint`, `bun run test:client` e `bun run test:website` passando.
  - Verificação visual em `1440×900` confirmando carregamento offline de `Oswald` + `DM Sans` (zero requests externos de fonte) e contraste WCAG nos botões `#CBD500`.

---

### Fase 1 — Shell Global & Redução de Densidade Prioridade 1 (App)
- **Objetivo:** entregar o maior ganho imediato de clareza e densidade nas 3 telas críticas e no shell principal.
- **Abordagem técnica:**
  - **Shell (`AppShell.tsx`, `AppModeRail`, `ConsoleSidebar`, `ElectronTitlebar`):** indicador ativo de `2px` à esquerda em `#CBD500`, hairlines `1px #1F1F1F`, marca `lk` + `lilka` no topo, remoção do link externo redundante `Lilka Website` da sidebar.
  - **`Console › Models` (`features/console/views/AiView/*`, `modelPresentation.ts`):** substituir o grid de cards aninhados e a barra duplicada de filtros por tabela flat agrupada por provedor (`FREE-AUTO`, `KILO GATEWAY`, `M5-HUB`, `OVHCLOUD AI`, etc.), faixa compacta `Lilka Free` e CTA único `+ Add model`.
  - **`Projects Hub` (`features/projects/ProjectsPage.tsx`, `ProjectsListLayout.tsx`, `projectsListHelpers.ts`):** substituir os cards passivos de 4 colunas e o ruído repetitivo `0 lines · 0 tasks` por tabela flat de 1 linha separando `ACTIVE & PINNED` (sinal operacional real) de `ALL WORKSPACES` (`Harness ready`).
  - **`Workspace › Lines` (`features/projects/views/ProjectAgenciesPage.tsx`, `AgencyTasksPanel.tsx`, `AgencyKanbanPane`):** remover `+ New task` duplicado e headers aninhados; separar abas `Stations` (trilha vertical limpa com handoffs `send_task`) e `Runs`, com CTA único `+ Run Line`.
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint`, `bun run test:client` e `bun run test:e2e:smoke` passando.
  - Paridade i18n (`en`/`pt`/`es`) preservada para novos rótulos.
  - Captura Playwright `1440×900` das 3 telas comparada aos prints de referência (`03`, `24`, `30`, `31`) confirmando eliminação de duplicidades e overflow horizontal zero.

---

### Fase 2 — Redução de Densidade do Console (`Overview`, `Tools`, `Hooks`, `Providers` e Catálogo)
- **Objetivo:** eliminar muros longos de cards e excesso de pílulas em todo o Console (cortando scrolls de `39.866px` em `Overview` e `36.864px` em `Tools`).
- **Abordagem técnica:**
  - **`Console › Overview` (`IntelligenceCatalogView`):** substituir os 714 cards em 3 colunas por barra KPI única (`Agents | Lines | Commands | Skills | Tools | Hooks`), grupos paginados por escopo (`~/.agents/` vs. projeto) e tabela escaneável de 1 linha.
  - **`Console › Tools` (`ToolsView`, `toolCatalogFilters.ts`):** substituir cards repetitivos por tabela filtrável de alta leitura (`NAME`, `SCOPE / PACK`, `EXECUTION`, `ACL / APPROVAL`) alinhada ao modelo `search_tools` + `call_tool`.
  - **`Console › Hooks` (`HooksView`):** substituir as 4 pílulas arredondadas por linha por colunas alinhadas (`HOOK / PACK`, `EVENT`, `SCOPE`, `STATUS`), barra de filtro em 2 linhas sem clipping horizontal e inspetor lateral com traço de precedência (`Subproject > Project > User`) + preview TypeScript.
  - **`Console › Providers`, `Agents`, `Lines`, `Commands`, `Skills`, `ACP`, `OAuth`, `Knowledge`:** migrar listas para linhas tabulares flat separando configurados/ativos do catálogo disponível, mantendo segredos sempre ocultos.
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint` e `bun run test:client` passando.
  - Captura Playwright `1440×900` validando redução drástica de altura vertical em `Overview` e `Tools` e zero clipping em `Hooks`.

---

### Fase 3 — Workspace de Projeto & Project Harness
- **Objetivo:** aplicar o mesmo rigor flat/minimalista ao núcleo diário de execução (`Conversas`, `Files`, `Git Diff`, `Terminals`, `Browser`) e ao editor do Harness.
- **Abordagem técnica:**
  - **Workspace (`features/chat/`, `ProjectWorkPage.tsx`, `SideChatsDrawer`, `MessagesList`, `ChatComposer`, `WorkspaceFilesPanel`, `WorkspaceChangesView`, `ReviewTerminalPanel`):** remover bordas pesadas de bolhas, chrome redundante de abas e sombras; destacar diffs, evidências, side chat System 1 / System 2 e divisores de compactação com hairlines `1px #1F1F1F`.
  - **Project Harness (`HarnessLayout.tsx`, `HarnessEditorial.module.css`, `LineStationsEditor.tsx`, `AgentsView`, `NativeMemoryWorkspace`, `KnowledgeLabsView`):** remover o seletor duplicado de largura total no Workflow e o scroll vertical empilhado; implementar cadeia horizontal `send_task` sobre split `Stations` + `Station Inspector`; simplificar `Agents`, `Skills`, `Memories` e `General` (mantendo estado real de erro de sync em `#E05252`).
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint`, `bun run test:client` e `bun run test:e2e:smoke` passando.
  - Captura Playwright `1440×900` cobrindo todas as abas de Workspace e Harness (incluindo Side Chat, Git Diff limpo/populado e Workflow).

---

### Fase 4 — Telas Secundárias do Shell (`Lil K-agent`, `Marketplace`, `Usage`, `Settings` & Overlays)
- **Objetivo:** concluir 100% de cobertura visual do aplicativo sem deixar telas herdando a estética antiga.
- **Abordagem técnica:**
  - **`Lil K-agent (Home)` (`features/home/`):** composer único focado, faixa operacional compacta de 1 linha e lista lateral limpa de threads.
  - **`Marketplace` (`features/console/views/MarketView/`):** layout split plano (catálogo à esquerda + inspetor de escopo `User`/`Project` e instalação à direita).
  - **`Usage` & `Subscriptions` (`features/usage/`):** números KPI em `Oswald`, gráfico flat `#CBD500` / `#386641`, filtro de escopo limpo, alerta discreto de sync (`COLLECTOR_ERROR`) e tabela flat de assinaturas.
  - **`Settings` (`SettingsPage.tsx`) & Overlays (`Notifications`, `Handoff`, `ProjectSwitcherDropdown`):** seções separadas por hairlines `1px`, formulários limpos sem caixas aninhadas e popovers flat com borda `1px #262626`.
- **Critérios de validação:**
  - `bun run typecheck`, `bun run lint`, `bun run test:client` e `bun run test:e2e:smoke` passando.
  - Verificação visual de todos os overlays (`Notifications`, `Handoff`, `Usage Sync Warning`, `Project Switcher`).

---

### Fase 5 — Demo `harness-engineer`, Prints Reais e Nova Landing Page (`src/client/website/`)
- **Objetivo:** implementar a nova Landing Page completa (`lilka.tech`) na identidade flat v1, substituindo todas as ilustrações 3D por screenshots reais capturados do app redesenhado com o projeto `harness-engineer` — sem renderizar árvore de pastas `.agents/` na UI.
- **Abordagem técnica:**
  - **Seed e captura automatizada (`src/infrastructure/repo/scripts/website/demo/seed.mjs` e `screenshots/capture.mjs`):** configurar o projeto de demonstração `harness-engineer` e capturar em `2x` (`1440×900`) as 4 telas reais do app redesenhado:
    1. `Workspace › Lines` (Hero showcase)
    2. `Project Harness › Lines › Workflow` (seção Transparência Total)
    3. `Console › Hooks` (seção Tools Dinâmicas & Hooks Explícitos)
    4. `Workspace › Git Diff` (seção Compartilhamento via Git)
  - **Landing Page (`LandingPage.tsx`, `copy/landing.pt.ts`, `lilka-landing.css`, `landing-media.ts`, `LandingVisuals.tsx`, `LineUseCasesSection.tsx`, `WebsiteBackground.tsx`):** implementar as 9 seções da LP v2 aprovada no Stitch (Header, Hero + app showcase, 5 Features Núcleo `01–05`, Transparência Total, Tools & Hooks, Lines em ciclo fechado `01→04` com loop `send_task` e abas `Engenharia de Software`/`Edição de Vídeo Agêntica`, Casos de Uso `2×2` + tabela "Sem Mágica / O que fica explícito", Compartilhamento via Git com texto + Git Diff real, CTA multiplataforma + rodapé minimalista).
  - **Páginas secundárias do site (`CompanyPage`, `SecurityPage`, `PapersPage`, `ContributePage`, `LegalPage`):** alinhar aos novos tokens flat (`#000000`, `#111111`, `#CBD500`, `#386641`, `#F2F2F2`, `Oswald` + `DM Sans`) em `globals.css` e `pages.css`.
  - Remover assets 3D obsoletos (`public/assets/landing/*.png|webp`) após validação para reduzir peso do bundle.
- **Critérios de validação:**
  - `bun run test:website` (incluindo `LandingPage.dom.test.tsx` atualizado e `seo.test.ts`), `bun run typecheck`, `bun run lint` e `node src/infrastructure/repo/scripts/website/check-bundle.mjs` passando.
  - Auditoria visual Playwright da LP em desktop (`1440×900`) e mobile (`390×844`) confirmando zero 3D, zero árvore `.agents/`, zero overflow horizontal e imagens nítidas com `harness-engineer`.

---

### Fase 6 — QA Integrador, Regressão Visual e Encerramento
- **Objetivo:** validar o conjunto completo (App + Website) ponta a ponta antes do merge/release.
- **Abordagem técnica:**
  - Executar suíte completa: `bun run typecheck && bun run lint && bun run test:client && bun run test:website && bun run test:e2e:smoke`.
  - Rodar auditoria comparativa Playwright em `1440×900` (antes em `screenshots/lilka-audit/` vs. depois) verificando densidade, contraste, acessibilidade de teclado/foco, i18n (`en`/`pt`/`es`) e ausência de marcas antigas.
  - Documentar entregas, métricas de redução de densidade e evidências em `.agents/work/brand-redesign-v1/findings.md`.
- **Critérios de validação:**
  - 100% dos checks automatizados verdes e zero regressão funcional ou visual.

---

## 4. Estratégia de Paralelização para o Modo Orchestrator

```text
Fase 0 (Tokens, Fontes & Marca)
  └── Fase 1 (Shell + Models + Projects + Workspace Lines)
        ├── [Paralelo A] Fase 2 (Console: Overview, Tools, Hooks, Providers)
        ├── [Paralelo B] Fase 3 (Workspace restante + Project Harness)
        └── [Paralelo C] Fase 4 (Lil K-agent Home, Marketplace, Usage, Settings)
              └── Fase 5 (Seed harness-engineer + capture.mjs + Landing Page v2)
                    └── Fase 6 (QA Integrador & Regressão Visual)
```

- A Fase 0 e a Fase 1 são pré-requisitos sequenciais curtos (evitam conflito em `globals.css` e `AppShell`).
- Após a Fase 1, **Fases 2, 3 e 4** operam em diretórios de features isolados (`features/console`, `features/chat|projects/harness`, `features/home|usage|settings|MarketView`) e podem rodar em paralelo no Orchestrator com zero conflito de merge.
- A Fase 5 aproveita `capture.mjs` sobre o app já redesenhado para gerar screenshots reais de `harness-engineer` automaticamente (sem mock manual).

---

## 5. Definição de Feito (DoD)

- [ ] Fontes **Oswald** e **DM Sans** empacotadas offline e aplicadas em todo o app e website.
- [ ] Tokens flat (`#000000`, `#111111`, `#CBD500`, `#386641`, `#F2F2F2`, `#1F1F1F`, `#E05252`, `4px`) ativos sem glassmorphism/sombras pesadas.
- [ ] Todas as telas de Prioridade 1 e Prioridade 2 redesenhadas com densidade reduzida e sem inventar funcionalidades.
- [ ] Nova Landing Page (`src/client/website/`) completa em 9 seções com prints reais do app (`harness-engineer`), zero 3D e zero árvore `.agents/` na UI.
- [ ] `bun run typecheck`, `bun run lint`, `bun run test:client`, `bun run test:website`, `bun run test:e2e:smoke` e `check-bundle.mjs` verdes.
- [ ] Paridade i18n (`en`, `pt`, `es`), acessibilidade e zero menções a marcas antigas verificadas.
- [ ] `findings.md` publicado em `.agents/work/brand-redesign-v1/findings.md`.
