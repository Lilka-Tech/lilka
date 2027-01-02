# Entrega — Refatoração do Console, Tools e Hooks

## O que foi implementado

1. **Nova estrutura da sidebar do Console (`ContextNav`, `console-navigation.ts`, `ConsolePage.tsx`)**:
   - Reorganizada em dois blocos com rótulos discretos em caixa alta e separador sutil:
     - **`INTELLIGENCE`**: `Overview`, `Agents`, `Lines`, `Commands`, `Skills`, `Tools`, `Hooks`, `MCP`, `Plugins`, `Knowledge`.
     - **`PROVIDERS`**: `Providers`, `Models`, `ACP`, `OAuth`.
   - Contadores dinâmicos alinhados à direita (`tabular-nums`) para `Agents`, `Lines`, `Commands`, `Skills`, `Tools` e `Hooks` via hook compartilhado `useConsoleIntelligenceInventory`.
   - **`Updates` movido para `Settings`** (`settings-navigation.ts` + `SettingsPage.tsx` com `<OwnershipChip owner="device" />`), com redirecionamento automático de rotas legadas (`/console/system/updates` e `/projects?view=console&section=updates` → `/projects?view=settings&section=updates`) e alias de compatibilidade (`catalog` → `overview`, `agencies` → `lines`).

2. **Remoção de duplicidade (`IntelligenceLayout.tsx`)**:
   - `Overview` mantém a visão consolidada "By project" com busca e filtros rápidos por tipo (agora incluindo todas as tools).
   - As telas individuais (`Agents`, `Lines`, `Commands`, `Skills`) abrem diretamente na listagem do tipo correspondente, sem repetir a barra de abas redundante.

3. **Nova seção `Tools` (`ConsoleToolsView.tsx` + `skillRouter.listSkillTools`)**:
   - Agrega todas as fontes de tools: `.agents/tools/` (global e por projeto), custom tools SQLite e scripts de skills adaptados via `tool.yaml` (`.agents/skills/{nome}/tool.yaml`).
   - Agrupa respeitando precedência `Subprojeto > Projeto > Usuário (No project)`.
   - Diferencia visualmente `.agents/tools/` / custom tools de `Skill · tool.yaml`, com filtro rápido de origem e painel de inspeção (metadados, caminho relativo, preview do código/YAML e link "Open in project").

4. **Nova seção `Hooks` (`ConsoleHooksView.tsx` + `hookConfigurationRouter.listScopedMemoryHooks`)**:
   - Agrega TS Hook Packs (`.agents/hooks/<pack>/`), TS Event Hooks (`.agents/hooks/<event>/`) e `memory.yaml` (`.agents/hooks/memory.yaml`).
   - Layout em lista densa agrupada por trigger do ciclo de execução (`SessionStart`, `PreToolUse`, `Compact`, `Stop`), exibindo evento de runtime, escopo ativo (`Subprojeto > Projeto > Usuário`) e status (`Active`, `Disabled`, `Overridden`), com filtro por escopo/projeto e inspeção detalhada.

## Validação Executada

- **Biome lint** (29 arquivos alterados): 0 erros.
- **Testes unitários e DOM** (`console/`, `settings/`, `i18n/`, `design-system-primitives`, incluindo `console-tools-and-hooks.dom.test.tsx`): **235 pass, 0 fail** (31.199 assertions em 53 arquivos).
- **Architecture guard** (`design-tokens.test.ts`): **3/3 pass**.
- **Dependency cruiser** (`depcruise`): **0 violações** (3.494 módulos, 15.025 dependências).
- **Runtime policy** (`check:runtime-policy`): passou.
- **Typecheck** (`tsc --noEmit`): 0 erros em todos os arquivos desta entrega (únicos erros reportados no workspace pertencem a `SubscriptionsManagerView.tsx`, editado em paralelo por outro agente).
- **Build de produção frontend** (`vite build --config src/client/lilka/vite.config.ts`): **✓ built in 9.16s**.
