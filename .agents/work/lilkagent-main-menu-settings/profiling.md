# Profiling — Botão de Configurações do Lil K-agent no Menu Principal

## Contexto e Causa Raiz

No commit `4f2229d72` (`refactor(settings): simplify Settings to 3 sections, unify Handoff with explicit models, and clean quick-actions dropdown`), a seção `lilkagent` foi removida de `Settings` e o componente `src/client/lilka/features/settings/LilkagentSettings.tsx` foi excluído.

Todos os redirecionamentos e links antigos passaram a apontar para `Console › Intelligence › Agents` (`/projects?view=console&section=agents`):

- `src/client/lilka/features/settings/settings-navigation.ts` (`resolveLegacySettingsRedirect('lilkagent')`)
- `src/client/lilka/features/home/HomePage.tsx` (`handleOpenLilkagentSettings`)
- `src/client/lilka/features/chat/ChatPage.tsx` (`handleManageAgent` em `homeMode`)
- `src/client/lilka/features/chat/components/ConfigCardPreview.tsx` (`sectionLinkTarget('lilkagent')`)

**Problema verificado na fonte real da verdade (`ConsolePage.tsx` e `IntelligenceDetailPanel.tsx`):**
`Console › Intelligence › Agents` renderiza `<IntelligenceCatalogView readOnly section="agents" />`. Para agentes de projeto (`projectId !== null`), existe o botão "Abrir no projeto" que leva ao Harness/Workshop. Para o `lilkagent` global (`scopeProjectId === null`), não há projeto associado e o painel só permite visualizar ou clonar para um projeto — deixando o `lilkagent` global sem nenhuma interface de edição.

## Mapeamento Técnico

### Menu Principal (`ProjectsListLayout`)
- **Arquivo:** `src/client/lilka/features/projects/ProjectsListLayout.tsx` + `ProjectsListLayout.module.css`
- **Componente:** `ProjectsSidebar` (linhas 259–277) renderiza os itens de navegação de topo (`Lil K-agent`, `Projects`, `Marketplace`, `Usage`, `Console`) e o rodapé (`HomeUpdateButton`, `Website`, `Settings`).
- O item `Lil K-agent` corresponde à view `'home'` com label `uiText('home.title')` (`"Lil K-agent"` nos 3 idiomas).
- **Restrição crítica de E2E e acessibilidade (`test/e2e/app/pages/app-shell.page.ts`):**
  - `homeNavButton` seleciona `getByRole('button', { name: /^(Lil K-agent|Home)$/i })`.
  - `settingsNavButton` seleciona `getByRole('button', { name: /^(Settings|Configuração|Configurações)$/i })`.
  - Portanto: (1) não aninhar `<button>` dentro de `<button>`; usar container `.sidebarItemRow` com dois `<button>` irmãos; (2) usar `aria-label={uiText('configCard.section.lilkagent')}` (`"Configure Lil K-agent"` / `"Configurar Lil K-agent"`) no botão de engrenagem para evitar colisão de seletor estrito no Playwright e melhorar a leitura por leitores de tela.

### Título da Janela e Roteamento (`AppShell.tsx` & `settings-navigation.ts`)
- `src/client/lilka/layouts/AppShell/AppShell.tsx` (`ModeRouteSync`, linhas 139–170):
  - `resolveActiveMode('/projects', '?view=home&section=lilkagent')` resolve `mode = 'projects'`, mantendo o mesmo estado do item Home.
  - `titles` já possui a entrada `lilkagent: uiText('settings.lilkagent.nav')` (linha 165), então `query.get('section') === 'lilkagent'` define automaticamente `document.title = "Lil K-agent · Lilka"`.
- `src/client/lilka/features/settings/settings-navigation.ts`:
  - `PERSONAL_SETTINGS_SECTIONS` deve permanecer estritamente `['account', 'handoff', 'execution']` (validado em `settings-navigation.test.ts` e `console-models-providers-settings.integration.test.tsx`).

### Componentes Reutilizáveis de Edição do Agente
Todos os editores já existem e suportam o `lilkagent` global (`scopeProjectId: null`):
1. `AgentRuntimeSection` (`src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx`): alterna entre **Model** (picker agrupado com busca + seleção de credencial/perfil OAuth) e **ACP** (seleção entre provedores/perfis ACP), além de `ResourceModelsSelectorPanel` (capability models). Persiste via `trpc.agentRouter.updateAgent`.
2. `AcpNativeOptions` (`src/client/lilka/features/console/views/AgentsView/tabs/AcpNativeOptions.tsx`): descobre sob demanda e persiste `acpOptions` (modelo/modo nativo do ACP) quando o backend ativo do agente é ACP.
3. `ConfigTab` (`src/client/lilka/features/console/views/AgentsView/tabs/ConfigTab.tsx`): descrição, estratégia de contexto, toggles de injeção (skill markdown / knowledge), `AgentIoProfileSection`, parâmetros de geração (temperatura, top P, penalidade). Já protege o nome/tipo nativo via `isNativeAgentIdentity(agent)`.
4. `PromptTab` (`src/client/lilka/features/console/views/AgentsView/tabs/PromptTab.tsx`): editor completo do System Prompt com contagem de tokens e histórico.
5. `SkillsTab` (`src/client/lilka/features/console/views/AgentsView/tabs/SkillsTab.tsx`): gestão de Tools, Skills, MCPs e Advisors.
6. `AgentDotAgentsBindingsPanel` (`src/client/lilka/features/hooks/AgentDotAgentsBindingsPanel.tsx`): edita `hook_pack` e `support_model` em `~/.agents/agents/lilkagent/AGENT.md`. Já trata `projectId={null}` omitindo links específicos de projeto (linha 163).

### Chaves i18n Existentes
Já existem em `en.ts`, `pt.ts` e `es.ts`:
- `home.title`, `configCard.section.lilkagent`, `settings.lilkagent.nav`, `settings.lilkagent.description`, `settings.lilkagent.notConfiguredBadge`, `settings.lilkagent.notConfiguredHint`, `settings.lilkagent.missingDescription`, `settings.lilkagent.tabsAria`, `settings.lilkagent.tab.model`, `settings.lilkagent.tab.tools`, `components.system.prompt.8269be`, `console.nav.hooks`.
- Necessário adicionar apenas 1 nova chave nos 3 locales: `settings.lilkagent.backToChat`.

## Decisões Alinhadas com o Usuário
1. **Superfície:** Tela dedicada inline na área principal do hub (`/projects?view=home&section=lilkagent`), mantendo o menu lateral principal visível, com suporte a deep-links e botão para voltar ao chat.
2. **Visibilidade do botão:** Ícone de engrenagem sempre visível de forma discreta à direita exclusivamente no item **Lil K-agent** da sidebar, com destaque no hover/foco e estado ativo quando a configuração estiver aberta.
