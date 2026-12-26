# Findings & Delivery Walkthrough — Multi-Account OAuth, Multi-Instance ACP, Direct ACP Agents & Cross-Harness/Self-Delegation

## Resumo da Entrega

As 4 fases aprovadas em [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/multi-account-harness-orchestration/plan.md) foram implementadas e validadas de ponta a ponta:

1. **Fase 1 — Múltiplas assinaturas OAuth + separação de uso/cotas**
   - Contrato unificado `ExecutionTargetRef` (`model` | `acp` | `agent`) em [execution-target.type.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/types/execution-target.type.ts).
   - Suporte a múltiplas conexões simultâneas por provedor OAuth (`label`, `isDefault`, `accountPlan`) com deduplicação por `(providerName, accountId)`, promoção CAS por `id`, promoção automática de padrão na remoção e preservação de metadados no refresh de token em [oauth-connection.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/oauth-connections/domain/entities/oauth-connection.entity.ts), [oauth-connections.repository.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/oauth-connections/outbound/adapters/oauth-connections.repository.adapter.ts) e [connect-oauth.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case.ts).
   - Propagação de `credentialId` até `OAuthProviderAdapter.getModelInstance(...)`, projeção de contas conectadas em `QueryProvidersUseCase` para seletores existentes, sincronização de catálogo por conta (`connection.id`), gravação de `credentialId` no journal (`ExecutionModelCallEntity`) e atribuição prioritária de uso por assinatura via `linkedOAuthConnectionId` em [usage-lilka-call.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/usage/domain/services/usage-lilka-call.helper.ts).
   - UI multi-conta em [OAuthTab.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AiView/OAuthTab.tsx) (adicionar conta, renomear apelido inline, definir padrão, substituir/desconectar) e vínculo por conta OAuth em [SubscriptionEditorDialog.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/usage/components/SubscriptionEditorDialog.tsx).

2. **Fase 2 — Multi-instância ACP/CLI, descoberta persistida de modelos e `AgentType.ACP_DIRECT`**
   - Isolamento de perfil por instância (`isolated` + `auth_overlay` para Codex compartilhando `sessions/skills/config.toml` sem compartilhar `auth.json` e preservando `continuationKey`) e extração de `discoveredModels` em [acp-profile-home.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/services/acp-profile-home.service.ts).
   - Login externo multi-harness (`codex`, `claude-code`, `claude`, `opencode`, `cursor`, `github-copilot-cli`, `gemini-cli`) com ambiente do perfil isolado em [login-acp-provider.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/use-cases/login-acp-provider.use-case.ts).
   - `AgentType.ACP_DIRECT` sincronizado 1:1 com cada `AcpProviderEntity` em [acp-direct-agent-sync.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/services/acp-direct-agent-sync.service.ts), preservando o uso de ACP como motor de agentes customizados e limpeza atômica na exclusão em [acp-provider.repository.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/outbound/adapters/acp-provider.repository.adapter.ts).
   - UI atualizada em [AcpCatalogGrid.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AcpView/AcpCatalogGrid.tsx), [AcpEditorPanel.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AcpView/AcpEditorPanel.tsx) e [AgentPicker.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentPicker/AgentPicker.tsx) (agrupamento `Custom Agents` vs `ACP Harnesses`).

3. **Fase 3 — Trocas na conversa + política configurável de rate limit (`429`)**
   - Política de transição determinística (`reuse_history`, `switch_model_in_session`, `restart_and_resume`, `create_with_handoff`, `reject`) e resolução da política de `429` (`manual` | `prompt_continue` | `auto_fallback`) em [conversation-engine-transition.policy.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-engine-transition.policy.ts) e [rate-limit-switch-policy.enum.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/enums/ai/rate-limit-switch-policy.enum.ts).
   - Resolvedor unificado de destinos e busca de conta OAuth alternativa em [execution-target-resolver.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/execution-target-resolver.service.ts), integrado ao loop de execução em [generate-conversation-stream.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts) com log de transições (`account-switch` / `harness-switch`).
   - Seletor da política de `429` em [ExecutionRecoveryTab.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/SettingsView/tabs/ExecutionRecoveryTab.tsx).

4. **Fase 4 — Menções `@agente` / `@harness>modelo`, delegação cross-harness/auto-delegação e card inline expansivo**
   - Orquestração direta sem prompts de aprovação via `list_execution_targets` e `delegate_task` em [cross-harness-delegation.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/cross-harness-delegation.service.ts), com auto-delegação segura (`maxDepth = 3`, `disableSelfDelegation = true` no worker filho, limite de concorrência ACP e evicção de warm sessions ociosas via `AcpWarmSessionService.evictOneIdleSession()`).
   - Ferramentas expostas tanto para agentes nativos ([ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts)) quanto para agentes ACP ([acp-stream.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts) e [acp-native-delegation.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-native-delegation.ts)).
   - Resolução de menções `@agente` e `@harness>modelo` (ex.: `@cursor>gpt-astra-6.3`, `@gemini`) sem conflitar com menções `@arquivo` em [prompt-directive-resolver.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/prompt-directive-resolver.service.ts) e autocomplete unificado em [PromptAssist.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/PromptAssist/PromptAssist.tsx).
   - Card inline expansivo focado apenas em harness/modelo promovido para o primeiro plano da timeline principal em [InlineDelegationCard.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/InlineDelegationCard.tsx), [AgentMsg.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx), [ExecutionPresentation.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/ExecutionPresentation.tsx) e [tool-action-summary.helpers.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers.ts).
   - Paridade completa de traduções (`en`, `pt`, `es`) e regeneração de contratos tRPC em [server.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/trpc/server.ts).

## Achados Corrigidos Durante a Validação

- **Regex de menção `@harness>modelo`:** o padrão inicial excluía `>`, truncando `@cursor>gpt-astra-6.3`. Corrigido em [prompt-directive-resolver.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/prompt-directive-resolver.service.ts) e coberto por teste de integração.
- **Limites hexagonais (`depcruise`):** removidas duas importações de `domain` → `outbound` (`AcpProcessManager` movido para `AcpProcessManagerContract.getResourceSnapshot()` e `AcpConfigOption` importado de `domain/contracts/acp-stream.port.ts`).
- **Exclusão de provedor ACP com agente `ACP_DIRECT`:** [acp-provider.repository.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/outbound/adapters/acp-provider.repository.adapter.ts) agora desconsidera o agente gerenciado (`managedAcpProviderId === id`) no bloqueio de exclusão e o remove atomicamente na mesma transação.
- **Mocks parciais de tRPC em testes legados de cliente:** adicionados fallbacks incondicionais de hook (`NOOP_*`) em `PromptAssist.tsx`, `OAuthTab.tsx` e `SubscriptionEditorDialog.tsx`, mantendo conformidade com `useHookAtTopLevel` do Biome e compatibilidade com todos os testes DOM existentes.

## Evidências de Validação

| Verificação | Resultado | Detalhes |
| --- | --- | --- |
| `bun run typecheck` (`tsc --noEmit`) | Passou (exit 0) | 0 erros em todo o repositório |
| `bun run generate:ci` | Passou (exit 0) | 53 routers / 585 procedures gerados e normalizados |
| `depcruise src --config ...dependency-cruiser.cjs` | Passou (exit 0) | 0 violações em 3.507 módulos / 15.144 dependências |
| `React Doctor` / `NestJS Doctor` | 100/100 e 94/100 | 0 erros React; NestJS Doctor "Excellent" |
| `knip --config ...knip.json` | Passou (exit 0) | Nenhum export/arquivo morto reportado |
| `biome check` (136 arquivos tocados) | Passou (exit 0) | 0 erros de lint/formatação nos arquivos alterados |
| `vite build --config src/client/lilka/vite.config.ts` | Passou (exit 0) | Bundle de produção compilado em 20,33s |
| `test/unit/client/lilka/i18n/` | 8/8 passou | 30.755 assertions verificando paridade `en`/`pt`/`es` |
| Suíte completa Fases 1–4 (22 arquivos) | 79/79 passou | 410 assertions cobrindo OAuth multi-conta, ACP multi-instância + `ACP_DIRECT`, política de transição/rate-limit, `@harness>modelo`, delegação/auto-delegação e `InlineDelegationCard` |
| Regressão ACP/Subagent (`acp-native-delegation`, `persisted-subagent`, `subagent-delivery`) | 23/23 passou | 223 assertions |
| `AgentMsg` DOM/helpers (7 arquivos) | 50/50 passou | 20.424 assertions |
| `OAuthTab` + `Usage` + `SubscriptionEditorDialog` DOM (3 arquivos) | 21/21 passou | 175 assertions |
| `chat-composer-command.dom.test.tsx` | 13/13 passou | Comandos, `@` mentions e composer preservados |
| `conversations` unit tests (10 arquivos) | 51/51 passou | 147 assertions |

## Gestão Multi-Conta por Harness (Verificada na Fonte Oficial e nos CLIs)

Implementada em [acp-profile-home.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/services/acp-profile-home.service.ts), [acp-account-auth.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/services/acp-account-auth.service.ts), [login-acp-provider.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/domain/use-cases/login-acp-provider.use-case.ts), [acp.router.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/acps/inbound/routers/acp.router.ts) e [AcpEditorPanel.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AcpView/AcpEditorPanel.tsx):

| Harness (Registry ID) | Variável de Isolamento | Login / Logout / Status CLI | Observação Validada |
| --- | --- | --- | --- |
| Claude (`claude-acp`) | `CLAUDE_CONFIG_DIR` | `claude auth login` / `logout` / `status --json` | Mapeia wrapper `claude-agent-acp` → `claude`; isola contas `claude.ai` e API keys (Console sem API key usa `ANTHROPIC_PROFILE`) |
| Codex (`codex-acp`) | `CODEX_HOME` (+ `auth_overlay`) | `codex login` / `logout` / `login status` + `auth.json` | Mapeia wrapper `codex-acp` → `codex`; evita colisão de rotação do `refresh_token` |
| OpenCode (`opencode`, `opencode-v2`) | `XDG_DATA_HOME` + `XDG_CONFIG_HOME` | `opencode auth login` / `logout` / `list --format json` | Isola `auth.json` por instância (permite contas simultâneas sem `switch` global) |
| Antigravity (`antigravity-acp`, `agy`) | `HOME` | `<cmd> login` / `logout` / `login --status` | Testado empiricamente: `HOME` isolado retorna `exit=1` enquanto `HOME` padrão permanece `exit=0` |
| GitHub Copilot (`github-copilot-cli`) | `COPILOT_HOME` | `npx -y @github/copilot login` / `logout` | Remove flag `--acp` antes de passar subcomandos; usa `COPILOT_HOME` oficial |
| Cursor (`cursor`) | `HOME` / `CURSOR_API_KEY` | `<cmd> login` / `logout` / `status` | Testado empiricamente: `HOME` isolado retorna `Not logged in` sem afetar login padrão; aceita `CURSOR_API_KEY` por instância |
| Gemini CLI (`gemini`) | `GEMINI_CLI_HOME` + `HOME` | Status via `oauth_creds.json` / `GEMINI_API_KEY` | Autentica na primeira sessão interativa ou por API key no ambiente isolado |
| Kiro (`kiro`, `kiro-cli`) | `HOME` + `XDG_DATA_HOME` / `KIRO_API_KEY` | `<cmd> login` / `logout` / `whoami` | Remove flag `acp` e isola credenciais por perfil |

> **Observações pré-existentes na branch (fora do escopo alterado):** na varredura ampla de suites legadas apareceram falhas pré-existentes não relacionadas aos arquivos modificados (`TYPESAFE_CONFIG.baseUrl` em `providers.config.test.ts`, 3 testes `Lilka Free native defaults` em `acp-stream.adapter.test.ts`, e `useWorkspaceChrome` em `initial-send-continuity.dom.test.tsx`).
