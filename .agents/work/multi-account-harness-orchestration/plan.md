# Plano de Implementação: Multi-Conta OAuth, Multi-Instância ACP/CLI, ACP como Agente e Orquestração `@` Cross-Harness

> **Slug:** `multi-account-harness-orchestration`  
> **Base técnica:** [profiling.md](./profiling.md)

---

## 1. Decisões Arquiteturais Fechadas

1. **ACP como agente de primeira classe (`AgentType.ACP_DIRECT`):** cada `AcpProviderEntity` sincroniza um `AgentEntity` gerenciado 1:1 (`type = AgentType.ACP_DIRECT`, `managedAcpProviderId = acpProvider.id`, escopo global, `executionSequence = [{ type: 'acp', id: acpProvider.id }]`). Agentes customizados continuam podendo escolher qualquer `AcpProviderEntity` como motor.
2. **Ferramental confiável sem prompt de autorização:** todo agente, harness ACP e modelo configurado no Lilka é ferramental aprovado. Referências via `@` e delegações via `delegate_task` executam diretamente, sem modal de aprovação nem exigência de cadastro prévio de permissão `ADVISOR` por par.
3. **Auto-delegação segura:** qualquer agente ou harness ACP pode delegar para si mesmo (ex.: Gemini atuando como revisor/orquestrador e chamando outro worker Gemini para implementar), protegido por `maxDepth = 3` e `allowNestedSelfDelegation = false` por padrão no worker filho para impedir loops infinitos.
4. **Política de limite de cota (`429`) configurável:** o usuário define em `UserSettingsEntity` (com override opcional por agente) entre `manual`, `prompt_continue` e `auto_fallback`.
5. **Exibição das delegações:** card expansível inline na conversa principal exibindo foco em **harness / modelo** (sem poluir com metadados de projeto/sistema), com status ao vivo, reasoning, tool calls e saída em streaming.

---

## 2. Contrato Compartilhado Base (`ExecutionTargetRef`)

Criar `src/server/shared/types/execution-target.type.ts` (com schemas Zod correspondentes) reutilizado por todas as fases:

```ts
export type ExecutionTargetRef =
  | {
      kind: 'model';
      modelId: UUID;
      credentialId?: UUID | null; // ProviderCredential.id OU OAuthConnectionEntity.id
    }
  | {
      kind: 'acp';
      acpProviderId: UUID;
      modelSlug?: string | null; // ex.: "gpt-astra-6.3"
      acpOptions?: Record<string, unknown>;
    }
  | {
      kind: 'agent';
      agentId: UUID;
      modelSlug?: string | null;
      credentialId?: UUID | null;
    };
```

---

## 3. Fases de Implementação

### Fase 1 — Multi-Conta OAuth de Assinaturas LLM e Separação no *Usage*

#### Objetivo
Permitir conectar, manter ativas, renovar e utilizar simultaneamente **duas ou mais assinaturas OAuth** do mesmo provedor (ex.: duas contas OpenAI ChatGPT), selecionáveis em agentes, modelos personalizados, roteadores e slots de capacidade, com rastreamento independente no módulo de *Usage*.

#### Escopo Técnico
1. **Entidade e persistência (`src/server/lilka/oauth-connections/`):**
   - `domain/entities/oauth-connection.entity.ts`: adicionar colunas opcionais `label?: string | null`, `isDefault: boolean` (default `false`), `accountPlan?: string | null`.
   - `domain/repositories/oauth-connections.repository.ts` e `outbound/adapters/oauth-connections.repository.adapter.ts`:
     - Adicionar `findAllByProvider(providerName)`, `findDefaultByProvider(providerName)` e `setDefault(id)`.
     - Evoluir `promote(data, previous, options?: { mode: 'add' | 'replace'; targetConnectionId?: string })`:
       - Em `mode: 'add'`, deduplicar por `(providerName, accountId)` (atualizando tokens se for a mesma conta) e criar nova linha se `accountId` for distinto; marcar `isDefault = true` automaticamente se for a primeira conta do provedor.
       - Em `mode: 'replace'` (ou refresh em `OAuthTokenRefreshService`), atualizar por `targetConnectionId` mantendo CAS por `(id, updatedAt)`.
   - `domain/use-cases/connect-oauth.use-case.ts` e `inbound/routers/oauth-connection.router.ts` + `inbound/dtos/oauth-connection.dto.ts`:
     - Aceitar `{ providerName, mode?: 'add' | 'replace', replaceConnectionId?: string, label?: string }` (mantendo retrocompatibilidade para chamadas legadas com string simples, ou migrando ambos os lados e rodando `bun run generate`).
     - Adicionar mutations `updateOAuthConnectionLabel` e `setDefaultOAuthConnection`.
   - `domain/use-cases/disconnect-oauth.use-case.ts`: ao remover a conta padrão, promover automaticamente a próxima conta conectada do mesmo provedor como padrão.
2. **Resolução de credencial em runtime:**
   - `src/server/shared/types/ai-provider.type.ts`: adicionar `credentialId?: string` em `AiModelConfig.provider`.
   - `src/server/shared/types/oauth-provider.port.ts` e `src/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter.ts`: aceitar `connectionId?: string` em `getModelInstance(modelName, providerName, connectionId?)`, resolvendo `findById(connectionId)` com fallback para `findDefaultByProvider(providerName)`.
   - `src/server/shared/modules/ai/ai.port.ts`: encaminhar `model.provider.credentialId` para `oauthProviderAdapter.getModelInstance(...)`.
   - `src/server/lilka/messages/outbound/adapters/ai.adapter.ts` (`toAiModelConfig` na linha 1534) e `src/server/lilka/agents/outbound/adapters/agent.repository.adapter.ts` (`modelWithCredential`): garantir que `credentialId` seja preservado quando o provider for `openai-account`.
3. **Catálogo de modelos e *Usage*:**
   - `src/server/lilka/models/domain/use-cases/query-models.use-case.ts`: chavear `lastAccountModelSyncByProvider` por `connection.id` e consolidar a união dos modelos descobertos sob o `ProviderEntity('openai-account')`.
   - `src/server/lilka/usage/domain/entities/usage-subscription.entity.ts` + `manage-usage-subscriptions.use-case.ts` + `query-usage-quotas.use-case.ts`: adicionar `linkedOAuthConnectionId?: string | null` e priorizar o match por `oauthConnectionId` antes do fallback por `providerKey`.
   - `src/server/lilka/messages/journal/domain/entities/execution-model-call.entity.ts` (e writer de telemetria): persistir `credentialId` / `oauthConnectionId` nas chamadas LLM.
4. **UI (`src/client/lilka/`):**
   - `features/console/views/AiView/OAuthTab.tsx`: listar todas as contas conectadas por provedor, botão **"Adicionar outra conta"**, edição inline de rótulo, badge/ação "Padrão", status individual e desconexão por conta.
   - `features/console/views/SettingsView/tabs/CustomModelsSettings.tsx`, `RouterModelEditor.tsx`, `DefaultCapabilityModelsPanel.tsx` e editor de agentes: popular o seletor de credenciais com as contas OAuth quando o modelo pertencer a `openai-account`.
   - `features/usage/components/SubscriptionEditorDialog.tsx`: permitir vincular assinatura de *Usage* a uma conta OAuth específica.

#### Critérios de Validação
- Testes de integração em `test/integration/server/lilka/oauth-connections/`:
  - Conectar duas contas OpenAI distintas (`accountId` diferentes) e confirmar que ambas permanecem `connected` simultaneamente.
  - Reconectar a mesma conta (`accountId` igual) atualiza tokens sem duplicar linha.
  - Refresh simultâneo das duas contas respeita CAS isolado por `connection.id` sem corromper uma à outra.
  - Desconectar a conta padrão promove a segunda conta sem interromper execuções futuras.
- Teste unitário/integração de `AiPort` + `OAuthProviderAdapter` + `AiAdapter.toAiModelConfig`: duas chamadas consecutivas com `credentialId = contaA` e `credentialId = contaB` enviam `Authorization` e `ChatGPT-Account-Id` distintos.
- Teste de integração em `test/integration/server/lilka/usage/query-usage-dashboard.use-case.integration.test.ts`: chamadas das duas contas OAuth contabilizam separadamente nas respectivas `UsageSubscriptionEntity`.
- Teste DOM em `test/unit/client/lilka/` cobrindo renderização de múltiplas contas em `OAuthTab`, adição de segunda conta e troca de conta padrão.

#### Definition of Done (DoD) — Fase 1
- [ ] 2+ assinaturas OpenAI ChatGPT podem ficar conectadas, renomeadas e operacionais ao mesmo tempo.
- [ ] Agentes, modelos personalizados e roteadores conseguem escolher explicitamente qual conta OAuth usar via `credentialId`.
- [ ] *Usage* contabiliza separadamente cada conta OAuth vinculada.
- [ ] `bun run generate:check`, `bun run typecheck`, `bun run lint` e todos os testes de `oauth-connections`, `models`, `usage` e `OAuthTab` passam sem falhas.

---

### Fase 2 — Multi-Instância ACP/CLI, Catálogo Persistido de Modelos e ACP como Agente Direto

#### Objetivo
Permitir múltiplas instâncias isoladas do mesmo harness ACP (Codex, Claude Code, OpenCode, Cursor, Gemini, Copilot), persistir os modelos descobertos de cada instância e promover toda instância ACP a **agente direto de primeira classe** (`AgentType.ACP_DIRECT`), preservando também o uso de ACP como motor de agentes customizados.

#### Escopo Técnico
1. **Entidade e perfis isolados (`src/server/lilka/acps/`):**
   - `domain/entities/acp-provider.entity.ts`: adicionar campos opcionais:
     - `profileMode?: 'default' | 'isolated' | 'auth_overlay'`
     - `managedHomeDir?: string | null`
     - `sharedHomeDir?: string | null`
     - `continuationKey?: string | null`
     - `authLabel?: string | null`
     - `discoveredModels?: Array<{ slug: string; name: string; optionId: string }> | null`
     - `discoveredConfigOptions?: AcpConfigOption[] | null`
     - `modelsDiscoveredAt?: Date | null`
   - Criar `domain/services/acp-profile-home.service.ts`:
     - Gera e valida diretórios seguros (`0700`) sob `<lilkaDataDir>/acp-profiles/<providerId>`.
     - Modo `isolated`: injeta variáveis de perfil por harness (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `XDG_CONFIG_HOME`/`XDG_DATA_HOME` para OpenCode, `HOME` isolado para Copilot/Cursor/Kiro).
     - Modo `auth_overlay` (para Codex): cria shadow home com symlinks para estado compartilhado (`sharedHomeDir`) e isola `auth.json` + arquivos de lock (`mcp-oauth-locks`, `thread-writer-locks`, `.sqlite-maintenance.lock`), gerando `continuationKey = codex:home:<sharedHomeDir>`.
     - Cleanup seguro do diretório gerenciado ao excluir a instância ACP.
   - `domain/use-cases/install-from-registry.use-case.ts`: aceitar `{ registryId, createNewInstance?: boolean, instanceName?: string, profileMode?: 'default' | 'isolated' | 'auth_overlay', sharedHomeDir?: string }`. Quando `createNewInstance: true`, cria nova `AcpProviderEntity` sem sobrescrever a existente.
   - `domain/use-cases/login-acp-provider.use-case.ts`: expandir `ACP_CLI_LOGIN_ARGS` para `codex`, `claude-code`, `opencode`, `cursor` e `github-copilot-cli`, sempre mesclando as variáveis de ambiente resolvidas pelo `AcpProfileHomeService`.
   - `domain/use-cases/test-acp-provider.use-case.ts` e `src/server/lilka/messages/domain/services/acp-warm-session.service.ts`: extrair opções de modelo de `result.configOptions` (opções de categoria `model` / `id === 'model'`) e persistir `discoveredModels`, `discoveredConfigOptions` e `modelsDiscoveredAt` no `AcpProviderEntity`.
   - `src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts`: mesclar o ambiente gerado por `AcpProfileHomeService` no spawn de qualquer instância com `profileMode !== 'default'`.
2. **ACP como Agente Direto (`AgentType.ACP_DIRECT`):**
   - `src/server/shared/enums/agents/agent-type.enum.ts`: adicionar `ACP_DIRECT = 'acp_direct'`.
   - `src/server/lilka/agents/domain/entities/agent.entity.ts`: adicionar `@ZodColumn({ type: 'uuid', nullable: true }) managedAcpProviderId?: UUID | null`.
   - Criar `src/server/lilka/acps/domain/services/acp-direct-agent-sync.service.ts`:
     - Sincroniza transacionalmente um `AgentEntity` (`type: AgentType.ACP_DIRECT`, `scopeType: AgentScopeType.GLOBAL`, `managedAcpProviderId: provider.id`, `name: provider.name`, `acpProvider: provider`, `executionSequence: [{ type: 'acp', id: provider.id }]`) em `create`, `update`, `installFromRegistry` e `delete` de `AcpProviderEntity`.
     - Rotina idempotente de backfill no bootstrap (`onModuleInit`) para instâncias ACP já existentes no banco local.
     - Proteger `UpdateAgentUseCase`/`DeleteAgentUseCase` contra remoção órfã de `ACP_DIRECT` (edição/remoção passa pelo ciclo de vida do `AcpProviderEntity`).
   - Revisar projeção portátil `.agents/` (`src/server/lilka/harness/portable-resources/`) para não exportar `ACP_DIRECT` efêmeros de máquina como agentes customizados do repositório.
3. **UI (`src/client/lilka/`):**
   - Console › ACP: botão **"Adicionar nova instância"** no catálogo do registry, seletor de `profileMode` (`Padrão`, `Perfil Isolado`, `Compartilhar histórico / Auth Overlay`), botão **Login** por instância, botão **Sincronizar modelos** e visualização dos modelos descobertos.
   - `components/molecules/AgentPicker/AgentPicker.tsx` e `AgentAgencyPicker`: exibir grupos claros **"Agentes"** e **"Harnesses ACP"** (permitindo iniciar conversa diretamente com qualquer instância ACP).
   - Console › Agentes: filtrar `AgentType.ACP_DIRECT` da listagem de agentes customizados (ou exibir em seção somente leitura com link para Console › ACP), mantendo a opção de escolher qualquer instância ACP como motor de um agente customizado.

#### Critérios de Validação
- Testes unitários de `AcpProfileHomeService`:
  - `isolated` gera diretórios independentes com permissões `0700` e variáveis de ambiente corretas para Codex, Claude Code e OpenCode.
  - `auth_overlay` cria symlinks corretos para o `sharedHomeDir` sem compartilhar `auth.json` e produz o mesmo `continuationKey` para duas instâncias Codex.
- Testes de integração em `test/integration/server/lilka/acps/`:
  - Instalar duas instâncias do mesmo `registryId` gera dois `AcpProviderEntity` e dois `AgentEntity` (`type: 'acp_direct'`) distintos.
  - Renomear ou excluir um `AcpProviderEntity` atualiza ou remove o `AgentEntity` `ACP_DIRECT` correspondente sem afetar agentes customizados que referenciam outro ACP.
  - `testAcpProvider` persiste `discoveredModels` e `discoveredConfigOptions` no SQLite.
  - `loginAcpProvider` inicia o processo de login com o `CODEX_HOME`/`CLAUDE_CONFIG_DIR` da instância específica.
- Teste DOM de `AgentPicker`: exibe agentes customizados e harnesses `ACP_DIRECT` agrupados e selecionáveis.

#### Definition of Done (DoD) — Fase 2
- [ ] É possível ter duas ou mais instâncias do mesmo harness ACP com logins isolados e funcionais.
- [ ] Cada instância ACP persiste sua lista de modelos descobertos para uso imediato no app.
- [ ] Toda instância ACP aparece diretamente como agente conversável no Lilka, mantendo também a opção de usá-la como motor em agentes customizados.
- [ ] `bun run generate:check`, `bun run typecheck`, `bun run lint` e testes de `acps`, `agents` e `AgentPicker` passam sem regressões.

---

### Fase 3 — Trocas na Conversa e Política Configurável de Limite (`429`/Cota)

#### Objetivo
Permitir trocar de conta OAuth, modelo ou instância ACP/modelo interno **no meio da conversa** com transição limpa de sessão/contexto, e permitir ao usuário configurar como o Lilka reage ao atingir limite de cota (`429` / rate limit).

#### Escopo Técnico
1. **Override de execução na conversa e política de transição:**
   - `src/server/lilka/conversations/domain/entities/conversation.entity.ts`: adicionar `@Column({ type: 'simple-json', nullable: true }) activeExecutionOverride?: ExecutionTargetRef | null`.
   - `src/server/lilka/messages/inbound/dtos/message.dto.ts` (`ConversationStreamInputSchema`) e `domain/types/closed-conversation-execution.types.ts`: aceitar `executionOverride?: ExecutionTargetRef` por turno (persistido na conversa quando o usuário altera no seletor do composer).
   - Criar `src/server/lilka/messages/domain/services/conversation-engine-transition.policy.ts`:
     - Classifica a mudança entre o motor anterior da conversa e o novo alvo em:
       - `reuse`: LLM → LLM ou troca de conta OAuth (o Lilka já detém o histórico em `MessageEntity`).
       - `switch_model_in_session`: mesma instância ACP, apenas `acpOptions.model` alterado (aplica via `AcpWarmSessionService.applyConfigOption()`).
       - `restart_and_resume`: duas instâncias ACP com mesmo `registryId` e mesmo `continuationKey` (`auth_overlay`) — encerra warm session antiga, sobe a nova instância e tenta retomar o `acpSessionId` nativo.
       - `create_with_handoff`: troca entre harnesses incompatíveis (ex.: LLM ↔ ACP ou Cursor ↔ Gemini) — usa `ContextCheckpointService` + `FallbackContinuationService` para gerar bloco de contexto consolidado (`sessionContext` / delta desde o último checkpoint) para o primeiro turno do novo motor.
     - Registra automaticamente o evento no `ConversationEntity.transitionLog` via `ConversationTransitionService` (`kind: 'model-switch' | 'account-switch' | 'harness-switch'`).
   - `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts`: aplicar `activeExecutionOverride` / `executionOverride` antes de montar o plano de execução e invocar a política de transição.
2. **Política configurável de limite (`429` / cota):**
   - `src/server/shared/enums/ai/rate-limit-switch-policy.enum.ts`: `MANUAL = 'manual'`, `PROMPT_CONTINUE = 'prompt_continue'`, `AUTO_FALLBACK = 'auto_fallback'`.
   - `src/server/lilka/user-settings/domain/entities/user-settings.entity.ts` (e DTO/router de user-settings): adicionar `rateLimitSwitchPolicy: RateLimitSwitchPolicy` (default `'manual'`).
   - `src/server/lilka/agents/domain/entities/agent.entity.ts`: adicionar campo opcional `rateLimitSwitchPolicy?: RateLimitSwitchPolicy | null` (override por agente; `null` herda de `UserSettingsEntity`).
   - `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts` + `ai.adapter.ts` + `acp-stream.adapter.ts`:
     - Padronizar detecção de erro de cota/rate limit (`errorCode: 'RATE_LIMIT_EXCEEDED'`, incluindo erros de limite vindos de ACP).
     - Se `manual`: emite erro claro com `errorCode: 'RATE_LIMIT_EXCEEDED'`.
     - Se `prompt_continue`: salva o estado parcial em `FallbackContinuationService`, emite `errorCode: 'RATE_LIMIT_EXCEEDED'` com lista de alternativas elegíveis (outras contas OAuth do mesmo provedor ou motores disponíveis) e expõe `continueGeneration` aceitando `executionOverride` para retomar de onde parou sem perder texto/tool calls parciais.
     - Se `auto_fallback`: avança automaticamente para a próxima entrada configurada na `executionSequence` ou próxima conta elegível configurada pelo usuário, usando `FallbackContinuationService` para continuidade transparente.
3. **UI (`src/client/lilka/`):**
   - `features/chat/components/ChatComposer/ChatComposer.tsx`: adicionar seletor rápido de **Conta / Modelo / Harness** integrado à barra do composer (exibindo conta OAuth ativa quando o modelo for `openai-account`, ou opções de modelo quando for ACP).
   - `features/chat/components/MessagesList/`: renderizar o marcador de transição (`transitionLog`) na timeline e, quando `errorCode === 'RATE_LIMIT_EXCEEDED'` com política `prompt_continue`, exibir card de ação **"Continuar com outra conta/modelo"** com 1 clique.
   - Console › Configurações (e Editor de Agente): adicionar seletor para **Comportamento ao atingir limite de cota** (`Manual`, `Perguntar para continuar com outra conta/modelo`, `Fallback automático`).

#### Critérios de Validação
- Testes unitários de `ConversationEngineTransitionPolicy` cobrindo todas as 4 transições (`reuse`, `switch_model_in_session`, `restart_and_resume`, `create_with_handoff`).
- Testes de integração em `test/integration/server/lilka/messages/`:
  - Trocar de Conta OpenAI A → Conta OpenAI B no meio da conversa mantém histórico intacto e grava `transitionLog`.
  - Trocar de LLM nativo → ACP (ou ACP A → ACP B sem `continuationKey` compartilhado) injeta contexto de handoff no primeiro turno do novo motor.
  - Simular HTTP `429` nos 3 modos de `rateLimitSwitchPolicy`:
    - `manual` retorna erro sem alternar;
    - `prompt_continue` preserva estado parcial e retoma com sucesso quando o cliente chama `continueGeneration({ executionOverride })`;
    - `auto_fallback` completa a resposta automaticamente no segundo backend preservando o texto parcial.
- Testes DOM para seletor no `ChatComposer`, card de retomada em `429` e configuração em Settings.

#### Definition of Done (DoD) — Fase 3
- [ ] O usuário consegue trocar conta OAuth, modelo ou harness no meio da conversa preservando contexto e vendo o marco na timeline.
- [ ] A reação a limite de cota (`429`) é configurável pelo usuário (`manual`, `prompt_continue`, `auto_fallback`) com retomada sem perda de progresso.
- [ ] `bun run generate:check`, `bun run typecheck`, `bun run lint` e todos os testes de `messages`, `conversations` e UI do chat passam.

---

### Fase 4 — Menções `@` (`@agente` e `@harness>modelo`), Orquestração Cross-Harness (com Auto-Delegação) e Card Expansível Inline

#### Objetivo
Permitir mencionar no composer qualquer agente do Lilka (incluindo o próprio agente/harness da conversa) ou qualquer par `harness>modelo` (ex.: `@cursor>gpt-astra-6.3`, `@gemini>gemini-2.5-pro`), orquestrar delegações cross-harness e self-delegation sem prompts de permissão, e exibir o acompanhamento em um **card expansível inline na conversa principal**.

#### Escopo Técnico
1. **Menções `@` estruturadas (`@agente` e `@harness>modelo`):**
   - `src/client/lilka/components/molecules/PromptAssist/PromptAssist.tsx`:
     - Expandir `PromptAssistOption['kind']` para `'command' | 'file' | 'agent' | 'harness-model'`.
     - No gatilho `@`, listar de forma agrupada e ranqueada:
       1. Arquivos do projeto;
       2. **Agentes** (customizados e `ACP_DIRECT`, **incluindo o agente/harness da conversa atual**);
       3. **Harness > Modelo** (`cursor>gpt-astra-6.3`, `opencode>gemini-2.5-pro`, `gemini>gemini-2.5-pro`, `openai-trabalho>gpt-5.4`) usando `discoveredModels` dos `AcpProviderEntity` + modelos das contas OAuth/provedores.
     - Aceitar `>`, `:`, `/` e `-` como separadores de busca.
     - Ao selecionar, manter o chip visual inline no draft (`PromptTargetChip`, exibindo ícone do harness/agente + modelo) e enviar `mentionedTargets: ExecutionTargetRef[]` junto do prompt (além do token legível `@cursor>gpt-astra-6.3` no texto).
   - `src/server/lilka/messages/domain/services/prompt-directive-resolver.service.ts`:
     - Resolver referências `@agente` e `@harness>modelo` **antes** de `resolveFileDirectives()`, impedindo que `@cursor>gpt-astra-6.3` seja rejeitado como caminho de arquivo inválido/inexistente.
     - Anexar ao contexto do turno um bloco estruturado `<lilka-delegation-targets>` listando cada alvo mencionado com seus identificadores canônicos (`targetRef`, label de harness/modelo) para que o agente orquestrador saiba exatamente qual alvo passar para `delegate_task`.
2. **Desbloqueio de orquestração cross-harness e auto-delegação:**
   - Criar `src/server/lilka/messages/domain/services/cross-harness-delegation.service.ts`:
     - Unifica o despacho de sub-execuções duráveis (`ConversationEntity` com `isSubagent: true`, `parentConversationId`, `delegationTargetMetadata: { harnessName, modelLabel, targetRef }`) tanto para **motor LLM nativo** quanto para **motor ACP** (incluindo aplicação de `acpOptions: { model: target.modelSlug }` específica do filho).
     - Suporta **auto-delegação** (`target.agentId === caller.id` ou mesmo `acpProviderId` do chamador), protegida por:
       - `maxDepth = 3` (hard ceiling);
       - `allowNestedSelfDelegation = false` por padrão no filho (o filho entra em modo executor/implementador em vez de re-delegar para si mesmo em loop);
       - `invocationId` idempotente (reaproveitando o padrão de recibos de `AcpDelegationInvocationEntity`).
   - Atualizar os 4 bloqueios atuais:
     - `src/server/lilka/messages/outbound/adapters/acp-native-delegation.ts`:
       - Remover o bloqueio `target.id !== this.caller.id` e `scope.ancestry?.agentPath?.includes(target.id)` (substituído pelo controle de `currentDepth < maxDepth` e `allowNestedSelfDelegation`).
       - Remover a exigência de permissão `ToolCallPermissionKind.ADVISOR` pré-cadastrada por par para alvos configurados no workspace/escopo (mantendo políticas customizadas quando explicitamente configuradas).
       - Expor `list_execution_targets` e `delegate_task` (aceitando `target: ExecutionTargetRef`, `prompt`, `name?`, `wait?: boolean`) no MCP interno servido ao agente ACP via `AcpWorkspaceBridge`.
     - `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts` (linha 225) e `cognitive-child-stream.ts` (linha 39): permitir execução de subagente com motor ACP quando disparado via `CrossHarnessDelegationService`.
     - `src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts` + `ToolSetBuilder`: expor exatamente as mesmas tools `list_execution_targets` e `delegate_task` para agentes LLM nativos (paridade total entre orquestrador nativo e orquestrador ACP).
     - `src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts` + `acp-warm-session.service.ts`:
       - Implementar eviction automática de warm sessions `ready` ociosas quando o pool estiver próximo de `maxProcesses` para abrir espaço para filhos ACP.
       - Aplicar cap de filhos ACP concorrentes por run (máx. 3) e propagação de `AbortSignal` do pai para cancelar todos os filhos imediatamente ao clicar em "Parar".
3. **Card Expansível Inline na Conversa Principal:**
   - Criar `src/client/lilka/components/molecules/AgentMsg/InlineDelegationCard.tsx` (integrado a `AgentMsg.tsx` nos stream parts de delegação/subagente):
     - **Cabeçalho compacto (sempre visível na mensagem principal):**
       - Badge exclusivamente do **harness / modelo** (ex.: `Cursor · gpt-astra-6.3`, `Gemini · gemini-2.5-pro`, `OpenAI Trabalho · gpt-5.4`).
       - Status ao vivo (`executando`, `concluído`, `erro`, `cancelado`), indicador pulsante durante streaming e duração.
       - Botão expandir/recolher inline + botão cancelar enquanto ativo.
     - **Corpo expandido inline:**
       - Tarefa delegada, timeline ao vivo do filho (reasoning, tool calls e texto em streaming via subscrição da sub-conversa/eventos `subagent-*`) e resposta final devolvida ao agente principal.
       - Mensagens de usuário na timeline também renderizam chips visuais para `@cursor>gpt-astra-6.3` e `@agente`.

#### Critérios de Validação
- Testes unitários de `PromptAssist` e `PromptDirectiveResolverService`:
  - `@cursor>gpt-astra-6.3` e `@gemini` resolvem como alvos estruturados sem disparar erro de arquivo (`ENOENT`) e preservando `@src/arquivo.ts` no mesmo prompt.
  - Múltiplas menções na mesma mensagem (`@AgenteA` + `@cursor>gpt-astra-6.3`) geram todos os alvos no bloco `<lilka-delegation-targets>`.
- Testes de integração em `test/integration/server/lilka/messages/`:
  - **Cross-harness (Nativo → ACP e ACP → ACP):** agente A delega para instância ACP B com `modelSlug` específico; `acpOptions.model` é aplicado apenas ao filho e o resultado retorna ao pai.
  - **Auto-delegação (ACP → mesmo ACP e Agente → mesmo Agente):** Gemini orquestrador delega implementação para outro worker Gemini, recebe o resultado e revisa; o worker filho não consegue re-delegar em loop (`allowNestedSelfDelegation = false`) e `maxDepth = 3` bloqueia profundidade excessiva.
  - **Gestão de pool ACP:** warm sessions ociosas são liberadas automaticamente para acomodar filhos ACP; cancelar o pai cancela o filho ACP sem deixar processo órfão.
- Testes DOM/E2E de UI:
  - Autocomplete `@` lista arquivos, agentes (inclusive o atual) e `harness>modelo`, inserindo chip visual.
  - `InlineDelegationCard` exibe badge de harness/modelo, atualiza status em tempo real, expande/recolhe o stream inline e permite cancelar execução em andamento.

#### Definition of Done (DoD) — Fase 4
- [ ] É possível mencionar `@agente` (inclusive o próprio agente/harness da conversa) e `@harness>modelo` (ex.: `@cursor>gpt-astra-6.3`) no composer com chips visuais.
- [ ] Agentes nativos e ACP orquestram outros agentes, harnesses ACP (com modelo específico) e a si mesmos sem prompts de autorização, respeitando `maxDepth = 3` e anti-loop no filho.
- [ ] Cada delegação aparece na conversa principal como um **card expansível inline** mostrando apenas harness/modelo, status, stream/tool calls e resultado.
- [ ] Nenhum processo ACP órfão permanece após conclusão ou cancelamento.

---

## 4. Definition of Done (DoD) Global do Projeto

A entrega completa só será considerada concluída quando **todos** os critérios abaixo forem comprovados com evidência de execução:

1. **Contratos e geração tRPC sincronizados:** `bun run generate:check` passa com diff limpo em `src/client/lilka/trpc`.
2. **Qualidade estática e arquitetura:** `bun run check` (`check:runtime-policy`, `typecheck`, `lint`, `knip`, `depcruise`, `check-repo-health`) passa com zero erros.
3. **Paridade i18n:** todas as novas chaves de texto adicionadas nos catálogos de idioma suportados pelo cliente (sem strings hardcoded visíveis ao usuário).
4. **Suítes de teste verdes:**
   - `bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/oauth-connections/ test/integration/server/lilka/acps/ test/integration/server/lilka/usage/`
   - `bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/messages/acp-native-delegation.integration.test.ts test/integration/server/lilka/messages/persisted-subagent.integration.test.ts test/integration/server/lilka/messages/subagent-delivery.integration.test.ts` + novos testes de integração das Fases 1–4
   - `bun run test:client`
   - `bun run test:e2e:smoke`
5. **Retrocompatibilidade verificada:** instalações existentes com 1 conta OAuth, instâncias ACP antigas e agentes customizados com motor ACP continuam funcionando sem migração manual do usuário.
6. **Walkthrough documentado:** `.agents/work/multi-account-harness-orchestration/findings.md` preenchido com evidências dos testes executados e decisões finais após implementação.
