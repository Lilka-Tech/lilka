# Relatório de Achados e Validação — Lilka v1 (`brand-redesign-v1`)

- **Plano:** [`plan.md`](./plan.md)
- **Documento de Marca (Google Docs v1.1):** [Lilka — Definição de Marca & Sistema Visual (v1)](https://docs.google.com/document/d/1cGTyld_efQSGFeR0WFmkHcpqQnxZb8BuMUWVhqGQOgE/edit?usp=drivesdk)
- **Board de Referência (Stitch — 19 telas):** [Lilka — Brand, LP & Minimalist App (v1)](https://stitch.withgoogle.com/projects/1644059434180584599)
- **Baseline Empírico:** 51 screenshots em [`screenshots/lilka-audit/manifest.json`](../../../screenshots/lilka-audit/manifest.json) (mantido fora do Git).

---

## 1. Entregas por Fase (Commits na Branch Atual)

| Fase | Commit | Escopo principal |
|---|---|---|
| **Fase 0** | `cd1a96e` | Fontes OFL offline (`Oswald` 500/600/700 e `DM Sans` 400/500/600) em `src/assets/fonts/` e `src/client/website/public/assets/fonts/`, monograma `lk` flat, tokens flat v1 (`.dark` `#000000`/`#111111`/`#CBD500`/`#386641`/`#F2F2F2` e `:root` claro `#F2F2F2`/`#FFFFFF`/`#000000`/`#386641`/`#CBD500`). |
| **Fase 1** | `90e0678` | Shell sidebar com barra esquerda de `2px` e lockup `lk` + `lilka` flat (removido link redundante `Lilka Website`), `Projects Hub`, `Console › Models` tabular agrupado por provedor, `Workspace › Lines`. |
| **Fase 2** | `9a90a4e` | `ConsoleCatalogGrid` convertido de muro de cards para tabela hairline de 1 linha com paginação de 24 itens por seção + i18n (`en`/`pt`/`es`), barra KPI em Oswald no `Console › Overview`, `Console › Hooks` alinhado + inspetor lateral, projetos ociosos sem ruído (`Harness ready`). |
| **Fase 3** | `d9c6135` | Superfícies flat no Workspace (`Chat`, `MessagesList`, `ChatComposer`, `Side Chats`, `Git Diff`, `Terminals`) e no `Project Harness` (`HarnessEditorial`, `Behaviors`, `Tools`, `Secrets`, `Memories`, `LineStationsEditor`). |
| **Fase 4** | `d8fe9d5` | `Home`, `Marketplace`, `Usage` (KPIs em Oswald + série `subscription` em `--lk-moss`), `Settings` (`.avatar` usando `--lk-on-accent`), `ProjectSwitcherDropdown`. |
| **QA Visual (Temas & Layout)** | `5c0e0d5` | Atualização dos seeds built-in no servidor (`DefaultAppearanceThemeData` e `LilkaDarkAppearanceThemeData`) para o sistema v1 e correção do overlap de grid no `LineStationsEditor.module.css`. |
| **Fase 5** | `001db50` | Seed `harness-engineer` + `capture.mjs` gerando 4 pares reais 2x (`PNG` + `WebP`) em `Lilka Dark`, nova Landing Page flat de 9 seções (`src/client/website/`), remoção dos assets 3D obsoletos (`public/assets/landing/`), OG/SEO atualizados. |
| **QA Visual (Contraste Claro)** | _este commit_ | Migração de `tone="accent"` (`text.module.css`), ícones ativos (`ContextNav.tsx`/`.module.css`) e `.metricValueAccent` (`EditorialSurface.module.css`) de `--lk-accent` para `--lk-accent-ink` (`#386641` no claro, `#CBD500` no escuro). |

---

## 2. Principais Achados Corrigidos durante a Execução

1. **Override de tema pelos seeds do servidor:** `AppearanceThemeSeed` reaplicava os hexes antigos azulados (`#f2f6f9`/`#1e3a4f` no claro e `#05070b`/`#5b9bd8` no escuro) sobre `document.documentElement`, ocultando os tokens v1 de `globals.css`. Ambos os seeds foram alinhados ao sistema Lilka v1 e passaram na verificação matemática WCAG AA `>= 4.5:1`.
2. **Overlap de layout no `LineStationsEditor`:** `.root` não ocupava toda a largura do container flex de `EditorTab`, gerando sobreposição entre `.listPane` (`06 Completed`/`07 Failed`) e `.inspector`. Ajustados `flex: 1 1 auto; width: 100%;` e `grid-auto-rows: max-content`.
3. **Baixo contraste de ícones no tema claro (`#CBD500` sobre `#F2F2F2`/`#E8E8E8`):** detectado nos spot-checks visuais de `Console › Overview` e `Console › Hooks`. Resolvido trocando `color`/`outline` de `--lk-accent` para `--lk-accent-ink` (`#386641` no claro, `#CBD500` no escuro), preservando `#CBD500` com tinta `#000000` exclusivamente em CTAs preenchidos.
4. **Screenshots reais do site em `harness-engineer`:** `capture.mjs` agora ativa `Lilka Dark`, define `lilka:work:filesPanelWidth = 840`, inclui hooks reais em `.agents/hooks/` e diff não-commitado em `src/routing/send-task.ts` e `test/send-task.test.ts`, gerando `lilka-lines-current`, `lilka-workflow-current`, `lilka-hooks-current` e `lilka-git-diff-current` (`.png` + `.webp`).
5. **Landing Page flat (`src/client/website/`):** 9 seções com todas as 5 features núcleo (`01`–`05`), diagrama em ciclo fechado com retorno `send_task`, tabela "Sem Mágica / O que fica explícito", compartilhamento via Git em prosa + screenshot real de `Git Diff` (sem árvore de pastas `.agents/`), zero 3D, zero travessões (`—`/`–`) e saldo líquido de `-534` linhas no commit `001db50`.

---

## 3. Evidências de Validação

| Verificação | Comando / Escopo | Resultado |
|---|---|---|
| **Typecheck** | `bun run typecheck` (`tsc --noEmit`) | Passou (`0` erros). |
| **Lint / Biome** | `bunx biome check --config-path src/infrastructure/repo/configs/biome.json` nos 64 arquivos alterados (`cd1a96e~1..HEAD`) | Passou (`0` erros, `7` avisos pré-existentes). |
| **Temas + Contraste WCAG AA** | `test/unit/server/lilka/modules/themes/` + `appearance-theme.seed.integration.test.ts` | `4 pass, 0 fail` (`>= 4.5:1` em `Lilka Default` e `Lilka Dark`). |
| **Console + Projects + AgenciesView** | `test/unit/client/lilka/features/console/` + `ProjectsListLayout.dom.test.tsx` + `AgenciesView/` | `232 pass, 0 fail` (Console+Projects) e `55 pass, 0 fail` (Themes+AgenciesView). |
| **Website Unit + DOM + SEO** | `bun run test:website` | `31 pass, 0 fail` (`261` assertions). |
| **Website Build + Bundle Check** | `bun run build:website && node src/infrastructure/repo/scripts/website/check-bundle.mjs` | Build em `1.01s`; todas as fontes, tours, docs legais, SEO e 4 pares `.png`/`.webp` validados. |
| **Paridade i18n** | Script Bun em `src/client/lilka/i18n/{en,pt,es}.ts` | `7.724` / `7.724` / `7.724` chaves (`0` faltantes, `0` extras). |
| **Guardrails de Copy (LP)** | Grep em `src/client/website/` | `0` ocorrências de `—`/`–` em `landing.pt.ts`; `0` menções a marca antiga ou `Agências`. |
| **Playwright Landing Page (`dist/website`)** | Desktop `1440×900` (`fullPage` + viewport) e Mobile `390×844` | `0px` overflow horizontal em ambos; fontes `["Oswald", "DM Sans", "DM Mono"]` offline (`externalRequests: []`, `pageErrors: []`). |
| **Playwright App Dark + Light (`harness-engineer`)** | `Projects`, `Console › Models`, `Console › Overview`, `Console › Hooks` em `1440×900` | `0px` overflow, `externalFonts: 0`, fontes `["Oswald", "DM Sans", "IBM Plex Mono"]`; contraste claro revalidado visualmente (`light-overview-fixed.png` e `light-hooks-fixed.png`). |
| **Client Suite Completa** | `bun run test:client` | `1.918 pass, 17 fail` (as 17 falhas são pré-existentes e não relacionadas aos arquivos de estilo/tema alterados: mocks sem `tRPC Context` / `WorkspaceChromeProvider`, ordem legada de menu de thread e sequência de execução). |
| **E2E Smoke** | `bun run test:e2e:smoke` | `9 pass, 8 fail` (todas pré-existentes: `01-onboarding` aguarda label antigo `New project|Novo projeto` e strict mode com 4 botões no card; `02`/`06` com composer desabilitado; `03` aguarda tab `Changes` em vez de `Git diff`; `04` em `ArrayContaining ["Plan", "Execute"]`; `07` `hotkey-badge-handoff` após reload). Fluxos de tema, `Console Providers & Models`, `Harness Secrets`, `Chat`, `Explorer/Monaco` e `Browser` passaram. |
