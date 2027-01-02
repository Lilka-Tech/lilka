# Plano — Refatoração da Navegação do Console, Tools e Hooks

## Decisões Arquiteturais

1. **Estrutura da sidebar do Console (`ContextNav` + `console-navigation.ts`)**:
   - Dois grupos claros em `CONSOLE_CATEGORIES`:
     - **`INTELLIGENCE`**: `Overview` (`overview`), `Agents` (`agents`), `Lines` (`lines`), `Commands` (`commands`), `Skills` (`skills`), `Tools` (`tools`), `Hooks` (`hooks`), `MCP` (`mcp`), `Plugins` (`plugins`), `Knowledge` (`knowledge`).
     - **`PROVIDERS`**: `Providers` (`providers`), `Models` (`models`), `ACP` (`acp`), `OAuth` (`oauth`).
   - `ContextNav` (`variant="explorer"`) passa a renderizar rótulos de grupo sutis em caixa alta (`role="group"` + `aria-labelledby`), separação discreta entre grupos e contadores alinhados à direita (`tabular-nums`) para `Agents`, `Lines`, `Commands`, `Skills`, `Tools` e `Hooks`.
   - Compatibilidade de rotas antigas: `catalog` resolve para `overview` (`/projects?view=console&section=catalog` e `/console/intelligence/catalog` continuam funcionando).

2. **Posicionamento de `Updates`**:
   - **Movido para `Settings`** (`PERSONAL_SETTINGS_SECTIONS` em `settings-navigation.ts` e renderizado em `SettingsPage.tsx` com `<OwnershipChip owner="device" />`).
   - Motivo: `Updates` é o único recurso `owner: 'device'` que ainda estava no Console; `Settings` já concentra configurações da instalação local (`transcription`, `execution`, `appearance`) e a sidebar principal já exibe `HomeUpdateButton` acima de `Settings`.
   - Redirecionamentos legados: `/console/system/updates`, `legacyConsolePath('updates')` e `/projects?view=console&section=updates` redirecionam para `/projects?view=settings&section=updates`.

3. **Fonte de dados de contadores, `Tools` e `Hooks`**:
   - Hook compartilhado `useConsoleIntelligenceInventory` alimenta simultaneamente os contadores da sidebar e as views (compartilhando o cache React Query/tRPC sem fetches duplicados).
   - **Tools (`ConsoleToolsView`)**: agrega todas as fontes sem omitir tools nativas/TS ou skill scripts:
     1. `.agents/tools/` globais e por projeto (`toolRouter.listGlobalToolCatalog` + `toolRouter.listProjectTools` por projeto);
     2. Custom/composed tools em SQLite (`customToolRouter.list` por projeto);
     3. Scripts de skills adaptados via `tool.yaml` (`.agents/skills/{nome}/tool.yaml`) via nova query read-only `skillRouter.listSkillTools` (consulta `skill_file_entity` + escaneia `.agents/skills/*/tool.yaml` respeitando precedência `Subprojeto > Projeto > Usuário`).
     - Agrupamento por escopo/projeto (`Subprojeto > Projeto > Usuário / No project`) e diferenciação visual monocromática clara entre `.agents/tools/` e `skill · tool.yaml`, com inspeção detalhada e filtro rápido de origem.
   - **Hooks (`ConsoleHooksView`)**: agrega todas as fontes de hooks do runtime:
     1. TS Hook Packs (`hookConfigurationRouter.listDotAgentsHookPacks` global + por projeto);
     2. Event-folder TS Hooks (`hookConfigurationRouter.listDotAgentsTsHooks` global + por projeto);
     3. Hooks declarativos `memory.yaml` via nova query read-only `hookConfigurationRouter.listScopedMemoryHooks` (respeitando `Subprojeto > Projeto > Usuário`).
     - Layout de lista densa agrupada por evento/trigger do ciclo de execução (`SessionStart`, `PreToolUse`, `Compact`, `Stop`), exibindo evento exato, escopo ativo/precedência, status (`Active` / `Disabled` / `Overridden`), filtro por projeto/escopo e painel de inspeção.
   - **Remoção de duplicidade**:
     - `Overview` mantém a visão consolidada "By project" com busca e filtros rápidos por tipo (incluindo todas as tools).
     - `Agents`, `Lines`, `Commands` e `Skills` abrem diretamente na lista filtrada sem repetir a barra redundante de abas de tipo.

## Arquivos a Alterar / Criar

### Backend / tRPC (somente queries read-only de listagem)
- `src/server/lilka/skills/inbound/dtos/skill.dto.ts` — schemas Zod de `SkillToolAdapterResponseSchema`
- `src/server/lilka/skills/inbound/routers/skill.router.ts` — query `listSkillTools` (lê `tool.yaml` de DB e `.agents/skills/*/tool.yaml` em subprojeto/projeto/usuário)
- `src/server/lilka/hooks/inbound/dtos/hook-configuration.dto.ts` — schema `ScopedMemoryHookEntrySchema`
- `src/server/lilka/hooks/inbound/routers/hook-configuration.router.ts` — query `listScopedMemoryHooks` (lê `memory.yaml` por escopo preservando `subproject > project > user`)
- `src/client/lilka/trpc/server.ts` — regenerado via `bun run generate`

### Frontend — Navegação, Settings e Shells
- `src/client/lilka/components/shells/ContextNav.tsx` & `ContextNav.module.css` — rótulos de grupo sutis em caixa alta, divisor discreto e suporte a `showZeroCount`
- `src/client/lilka/features/console/console-navigation.ts` — novos grupos `INTELLIGENCE` / `PROVIDERS`, novas seções, alias `catalog -> overview`, redirect de `updates`
- `src/client/lilka/features/console/ConsolePage.tsx` — contadores dinâmicos via `useConsoleIntelligenceInventory`, roteamento das novas seções e remoção de `updates`
- `src/client/lilka/features/settings/settings-navigation.ts` & `SettingsPage.tsx` — adição de `updates` em Settings com `<UpdatesTab />`
- `src/client/lilka/features/projects/ProjectsListLayout.tsx` & `src/client/lilka/layouts/AppShell/AppShell.tsx` — suporte a alias `catalog -> overview` e redirecionamento de `updates` para Settings

### Frontend — Views de Intelligence, Tools e Hooks
- `src/client/lilka/features/console/hooks/useConsoleIntelligenceInventory.ts` (novo) — agregação cacheada de agents, lines, commands, skills, tools e hooks + contadores
- `src/client/lilka/features/console/views/IntelligenceCatalogView/IntelligenceLayout.tsx` — prop `entityFilter` para telas dedicadas sem barra de abas redundante, mantendo `Overview` consolidado com todas as tools
- `src/client/lilka/features/console/views/IntelligenceCatalogView/IntelligenceDetailPanel.tsx` — suporte a inspeção de tools `.agents/tools/` e `skill · tool.yaml`
- `src/client/lilka/features/console/views/ToolsView/ConsoleToolsView.tsx` & `ConsoleToolsView.module.css` (novos) — catálogo e inspeção de todas as tools agrupadas por escopo (`Subprojeto > Projeto > Usuário`)
- `src/client/lilka/features/console/views/HooksView/ConsoleHooksView.tsx` & `ConsoleHooksView.module.css` (novos) — visão agrupada por trigger (`SessionStart`, `PreToolUse`, `Compact`, `Stop`), escopo ativo, status e inspeção
- `src/client/lilka/i18n/en.ts`, `pt.ts`, `es.ts` — chaves i18n com paridade total

### Testes
- `test/unit/client/lilka/features/console/console-navigation.test.ts` — atualizar para nova estrutura e redirects
- `test/unit/client/lilka/features/settings/settings-navigation.test.ts` — atualizar para `updates` em Settings
- `test/unit/client/lilka/features/console/intelligence-tools.dom.test.tsx` — garantir compatibilidade e cobertura das novas fontes
- `test/unit/client/lilka/features/console/console-tools-and-hooks.dom.test.tsx` (novo) — testes DOM para sidebar agrupada com contadores, `ConsoleToolsView` (`.agents/tools/` vs `tool.yaml`, precedência de escopo) e `ConsoleHooksView` (agrupamento por trigger, escopo e status)
- `test/e2e/app/pages/app-shell.page.ts` & `console-settings.page.ts` — manter tipos de seção sincronizados
