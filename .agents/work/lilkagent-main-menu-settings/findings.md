# Findings & Walkthrough — Configurações do Lil K-agent e Composer Principal

## O que foi implementado

1. **Botão de engrenagem no composer do Lil K-agent (`ChatComposer.tsx`, `ChatPage.tsx`, `HomeOnboardingThread.tsx`, `HomePage.tsx`)**
   - Adicionada a prop opcional `onOpenAgentSettings` em `ChatComposer`, renderizando o botão de engrenagem (`data-testid="composer-lilkagent-settings"`, `aria-label="Configure Lil K-agent"`) imediatamente ao lado do botão de anexo (`AttachmentPicker`) na barra inferior do composer.
   - Conectado exclusivamente em `homeMode` (rascunho, conversa ativa e fluxo de onboarding da Home), abrindo `/projects?view=home&section=lilkagent`.

2. **Tela principal (`homeMode`) exclusiva para o `lilkagent` (`ChatPage.tsx`)**
   - Em `homeMode`, a lista de agentes mantém exclusivamente o `lilkagent` global (sem anexar agentes `acp_direct` como OpenCode).
   - `hideAgentPicker={homeMode}` garante que o seletor/dropdown de agentes não apareça no chat do Lil K-agent.

3. **Remoção do sufixo/prefixo `ACP` nos rótulos de agente (`AgentPicker.tsx`)**
   - Agentes cujo motor de execução é ACP exibem apenas seu nome (`lilkagent`) sem o sufixo `· ACP` nas opções do seletor nem o prefixo `ACP · ` no papel/descrição.

4. **Superfície dedicada de edição do Lil K-agent (`LilkagentSettings.tsx`, `settings-navigation.ts`, `ProjectsListLayout.tsx`)**
   - Rota `/projects?view=home&section=lilkagent` mantém a sidebar principal visível com botão **Voltar ao chat** e 4 abas: **Model & execution** (`AgentRuntimeSection` + `AcpNativeOptions` + `ConfigTab`), **System prompt** (`PromptTab`), **Tools & capabilities** (`SkillsTab`) e **Hooks** (`AgentDotAgentsBindingsPanel`).
   - `Settings` global permanece restrito às 3 seções (`Account`, `Handoff`, `Execution`).
   - Atalhos (`HomeWelcomeMessage`, `ChatPage` em `homeMode`, `ConfigCardPreview`, `/settings/lilkagent`) redirecionam para `/projects?view=home&section=lilkagent`.

## Validação executada

- Testes unitários e DOM: `settings-navigation.test.ts`, `ProjectsListLayout.dom.test.tsx`, `AgentAgencyPicker.helpers.test.ts` e `LilkagentSettings.dom.test.tsx`.
- Qualidade estática: `biome check` e `bun run typecheck` (`tsc --noEmit`).
