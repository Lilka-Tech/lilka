# Plano de Execução — Configurações do Lil K-agent no Menu Principal

## Objetivo

Restaurar a capacidade de configurar integralmente o `lilkagent` global (modelo, credencial, provedor ACP, opções nativas ACP, capability models, system prompt, ferramentas/skills/MCPs e hooks) através de um botão de configurações (`Settings`) **exclusivo no item Lil K-agent do menu principal** (`ProjectsSidebar`), mantendo `Settings` global restrito às 3 seções (`Account`, `Handoff`, `Execution`).

## Fluxo de Navegação

```mermaid
flowchart LR
  SidebarItem["Sidebar: Lil K-agent"] -->|clique no item| HomeChat["/projects?view=home (HomePage)"]
  SidebarGear["Sidebar: engrenagem (exclusivo Lil K-agent)"] -->|clique na engrenagem| LilkagentCfg["/projects?view=home&section=lilkagent (LilkagentSettings)"]
  LilkagentCfg -->|Voltar ao chat / clique em Lil K-agent| HomeChat
  Legacy["/settings/lilkagent, HomeWelcomeMessage, ConfigCardPreview, ChatPage(homeMode)"] --> LilkagentCfg
```

---

## Fase 1 — Contrato de Navegação e i18n

### [MODIFY] `src/client/lilka/features/settings/settings-navigation.ts`
- Manter `PERSONAL_SETTINGS_SECTIONS` inalterado (`account`, `handoff`, `execution`).
- Adicionar `LILKAGENT_SETTINGS_SECTION = 'lilkagent'`, `isLilkagentSettingsSection(value)` e `lilkagentSettingsPath()` retornando `'/projects?view=home&section=lilkagent'`.
- Atualizar `projectsHubPath('home', section)` para retornar `'/projects?view=home&section=lilkagent'` quando `section === 'lilkagent'`, preservando `'/projects?view=home'` nos demais casos.
- Atualizar `resolveLegacySettingsRedirect('lilkagent')` para retornar `lilkagentSettingsPath()` em vez de `projectsHubPath('console', 'agents')`.

### [MODIFY] `src/client/lilka/i18n/en.ts`, `src/client/lilka/i18n/pt.ts`, `src/client/lilka/i18n/es.ts`
- Adicionar a chave `settings.lilkagent.backToChat` mantendo paridade nos 3 idiomas:
  - `en`: `'Back to chat'`
  - `pt`: `'Voltar ao chat'`
  - `es`: `'Volver al chat'`

---

## Fase 2 — Superfície Dedicada de Configuração do Lil K-agent

### [NEW] `src/client/lilka/features/home/LilkagentSettings.tsx`
Criar a superfície dedicada do `lilkagent` global dentro de `features/home/`:
- Consulta `trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 15_000 })` e resolve o agente global com `findGlobalLilkagent(...)`.
- Também consulta `trpc.acpRouter.queryAcpProviders.useQuery()` para localizar o provedor ACP completo (`id`, `name`, `command`, `args`, `envData`) quando o backend ativo for ACP.
- Usa `ContentShell` com:
  - `breadcrumbs={[uiText('home.title'), uiText('chat.settings.cfe85a')]}`
  - `title={uiText('settings.lilkagent.nav')}`
  - `description={uiText('settings.lilkagent.description')}`
  - `icon="Agents"`
  - `headerActions`: botão **Voltar ao chat** (`onBackToChat`, ícone `Chat`) + `<Chip>` de status (modelo/ACP ativo ou badge "Não configurado").
- Trata estados de carregamento, erro (com retry) e agente ausente.
- Quando `!isLilkagentConfigured(lilkagent)`, exibe `InlineStatus` com atalhos diretos para `Console › Providers` e `Console › ACP`.
- `TopBar` com 4 abas:
  1. **`model` (`Model & execution`)**:
     - `CollapsibleCard` com `<AgentRuntimeSection agent={lilkagent} embedded onSaved={handleRuntimeSaved} />` e atalhos rápidos para `Providers` e `ACP`. `handleRuntimeSaved` invalida `utils.messageRouter.queryExecutorReadiness.invalidate()` para que o chat da Home reflita imediatamente a troca de modelo/ACP.
     - Quando o backend ativo for ACP (`activeAcpProvider`), exibe `<CollapsibleCard>` com `<AcpNativeOptions provider={activeAcpProvider} saved={lilkagent.acpOptions} onChange={handleSaveAcpOptions} />`, persistindo `acpOptions` via `trpc.agentRouter.updateAgent`.
     - `<ConfigTab agent={lilkagent} />` (descrição, estratégia de contexto, injeção de contexto/skills, I/O profile, parâmetros de geração).
  2. **`prompt` (`System prompt`)**: `<PromptTab agent={lilkagent} />`.
  3. **`tools` (`Tools & capabilities`)**: `<SkillsTab agent={lilkagent} onOpenMarketplace={() => navigate(projectsHubPath('marketplace'))} />`.
  4. **`hooks` (`Hooks`)**: `<AgentDotAgentsBindingsPanel projectId={null} agentName={lilkagent.name} />`.

---

## Fase 3 — Botão Exclusivo no Menu Principal e Atualização dos Atalhos

### [MODIFY] `src/client/lilka/features/projects/ProjectsListLayout.tsx` e `ProjectsListLayout.module.css`
- Em `ProjectsListLayout`:
  - Calcular `homeSettingsOpen = view === 'home' && isLilkagentSettingsSection(searchParams.get('section'))`.
  - Criar `openLilkagentSettings = useCallback(() => navigate(lilkagentSettingsPath()), [navigate])`.
  - Passar `homeSettingsOpen` e `onOpenLilkagentSettings` para `ProjectsSidebar`.
  - No conteúdo principal (`view === 'home'`), renderizar `homeSettingsOpen ? <LilkagentSettings onBackToChat={() => selectView('home')} /> : <HomePage />`.
- Em `ProjectsSidebar`:
  - **Exclusivamente** no item `Lil K-agent`, renderizar `.sidebarItemRow` contendo:
    1. O `<SidebarItem>` principal (`Lil K-agent`), ativo quando `view === 'home' && !homeSettingsOpen`.
    2. Um `<button type="button">` irmão à direita com `<Icon name="Settings" size="sm" />`, `aria-label={uiText('configCard.section.lilkagent')}`, `title={uiText('configCard.section.lilkagent')}`, `aria-current={homeSettingsOpen ? 'page' : undefined}`, `data-testid="sidebar-lilkagent-settings"`.
  - Estilo em `ProjectsListLayout.module.css`:
    - `.sidebarItemRow`: `display: flex; align-items: center; gap: 2px; border-radius: 8px;`
    - `.sidebarItemAction`: sempre visível de forma discreta (`width: 28px; height: 28px; color: var(--lk-fg-3); border-radius: 6px;`), destacando no `:hover` / `:focus-visible` (`background: var(--lk-bg-3); color: var(--lk-fg);`) e com estilo ativo `.sidebarItemActionActive` (`background: var(--lk-accent-soft); color: var(--lk-accent);`) quando `homeSettingsOpen` for verdadeiro.
  - Nenhum outro item da sidebar recebe esse botão.

### [MODIFY] Atualização de atalhos existentes para o `lilkagent`
- `src/client/lilka/features/home/HomePage.tsx`: `handleOpenLilkagentSettings` navega para `lilkagentSettingsPath()`.
- `src/client/lilka/features/chat/ChatPage.tsx`: `handleManageAgent` em `homeMode` navega para `lilkagentSettingsPath()`.
- `src/client/lilka/features/chat/components/ConfigCardPreview.tsx`: `sectionLinkTarget('lilkagent').to` aponta para `lilkagentSettingsPath()`.

---

## Fase 4 — Testes e Validação

### Testes Automatizados
1. **Atualizar `test/unit/client/lilka/features/settings/settings-navigation.test.ts`**:
   - Garantir `PERSONAL_SETTINGS_SECTIONS` inalterado (`account`, `handoff`, `execution`).
   - Validar `lilkagentSettingsPath()`, `projectsHubPath('home', 'lilkagent')` e `resolveLegacySettingsRedirect('lilkagent') === '/projects?view=home&section=lilkagent'`.
2. **Atualizar `test/unit/client/lilka/features/projects/ProjectsListLayout.dom.test.tsx`**:
   - Validar que o botão `[data-testid="sidebar-lilkagent-settings"]` existe exclusivamente na linha do `Lil K-agent` e tem `aria-label` distinto do botão global de Settings.
   - Validar que o clique abre `/projects?view=home&section=lilkagent`, marca o botão como `aria-current="page"` e renderiza `LilkagentSettings`.
   - Validar que clicar em `Lil K-agent` (ou em "Voltar ao chat") retorna para `/projects?view=home` e renderiza `HomePage`.
3. **Criar `test/unit/client/lilka/features/home/LilkagentSettings.dom.test.tsx`**:
   - Validar renderização de `LilkagentSettings` com `lilkagent` global (configurado e não configurado), alternância entre as 4 abas (`model`, `prompt`, `tools`, `hooks`), exibição de `AcpNativeOptions` quando o backend ativo é ACP, e ação `onBackToChat`.
4. **Executar suítes e checks**:
   - `rtk bun test test/unit/client/lilka/features/settings/settings-navigation.test.ts test/unit/client/lilka/features/projects/ProjectsListLayout.dom.test.tsx test/unit/client/lilka/features/home/LilkagentSettings.dom.test.tsx`
   - `rtk bun test test/integration/client/lilka/console-models-providers-settings.integration.test.tsx`
   - `rtk bun run typecheck`
   - Verificação de lint (`biome`) nos arquivos alterados e paridade i18n (`en`/`pt`/`es`).

## Critérios de Definição de Feito (DoD)
- [ ] Apenas o item **Lil K-agent** no menu principal exibe o botão de engrenagem à direita, sempre visível de forma discreta e com destaque no hover/ativo.
- [ ] Clicar na engrenagem abre a tela dedicada em `/projects?view=home&section=lilkagent` mantendo a sidebar principal visível.
- [ ] A tela permite editar modelo/credencial, provedor ACP, opções nativas ACP, capability models, parâmetros, system prompt, tools/skills/MCPs e hooks do `lilkagent` global.
- [ ] `Settings` global continua apenas com `Account`, `Handoff` e `Execution`.
- [ ] Todos os atalhos existentes (`HomeWelcomeMessage`, `ChatPage` em `homeMode`, `ConfigCardPreview`, `/settings/lilkagent`) direcionam para a nova tela editável.
- [ ] Typecheck, lint, paridade i18n e testes unitários/integração passando sem regressões.
