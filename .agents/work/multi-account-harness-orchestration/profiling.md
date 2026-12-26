# Profiling: Multi-Conta OAuth, Multi-Instância ACP/CLI, ACP como Agente, Menções `@` e Orquestração Cross-Harness

> **Slug:** `multi-account-harness-orchestration`  
> **Referência externa auditada:** `pingdotgg/t3code` (branch `main`, código-fonte inspecionado diretamente)  
> **Base local auditada:** `lilka` (workspace atual, inspecionado via `spannercg` e leitura direta de código)

---

## 1. Objetivo e Escopo

Consolidar o levantamento técnico para evoluir o harness do Lilka em **quatro frentes integradas**, incorporando padrões comprovados do T3 Code adaptados à arquitetura NestJS + TypeORM + tRPC + ACP do Lilka:

1. **Multi-conta OAuth de assinaturas LLM:** manter duas ou mais assinaturas (ex.: duas contas OpenAI ChatGPT) conectadas, autenticadas e funcionais simultaneamente, com rastreamento separado no módulo de *Usage*.
2. **Multi-instância de ACP/CLI + ACP como Agente de Primeira Classe:** rodar múltiplas instâncias do mesmo harness (Codex, Claude Code, OpenCode, Cursor, Gemini, Copilot) com `HOME`/perfis isolados ou em `authOverlay`, descobrindo e persistindo os modelos de cada harness, e permitindo usar ACP tanto como **motor de um agente** quanto **diretamente como agente nativo do Lilka**.
3. **Trocas na conversa e política configurável de limite (`429`/cota):** trocar conta OAuth, modelo ou instância ACP no meio da conversa com preservação de contexto, e tornar configurável pelo usuário o comportamento ao atingir limite de cota.
4. **Menções `@` de Agentes e `harness>modelo` + Orquestração (incluindo Auto-Delegação) + Card Expansível Inline:** permitir mencionar no composer qualquer agente do Lilka (inclusive o próprio agente/harness da conversa atual) ou um par `harness>modelo` (ex.: `@cursor>gpt-astra-6.3`), orquestrar delegações cross-harness/self-delegation e acompanhar o resultado em um **card expansível inline na conversa principal**.

---

## 2. Padrões de Referência no T3 Code (`pingdotgg/t3code`)

### 2.1 Instâncias de Provedor e Multi-Conta

No T3 Code, um provedor nunca é singleton por tipo; tudo é endereçado por **`ProviderInstanceId`** (`packages/contracts/src/providerInstance.ts`):

- **`ProviderInstanceConfig`:** `{ driver, displayName, accentColor, environment, enabled, usageAccess, config }`. Duas assinaturas OpenAI viram instâncias distintas (ex.: `codex-work`, `codex-personal`) sob `driver: "codex"`.
- **Cofre isolado (`apps/server/src/provider/ProviderCredentialStore.ts`):** chaveia credenciais por `provider-auth-${sha256(driver.length + ":" + driver + bindingId)}`.
- **Múltiplas contas ChatGPT (`apps/server/src/provider/CodexChatGptAuth.ts`, `packages/client-runtime/src/chatGptAccounts.ts`):** mantém lista de sessões (`Sessions { activeClientId, sessions }`) e expõe métodos `chatgpt-profile:<id>` + `chatgpt-change-account`.

### 2.2 Multi-Instância CLI e Isolamento de `HOME` (`CodexHomeLayout.ts`)

Para CLIs que guardam estado e login em disco (`apps/server/src/provider/Drivers/CodexHomeLayout.ts` e `CodexManagedHome.ts`), o T3 oferece dois modos:

- **`direct`:** diretório `CODEX_HOME` próprio por instância (isolamento total de login e histórico).
- **`authOverlay` (shadow home):** diretório exclusivo de autenticação (`shadowHomePath`) com symlinks para o `sharedHomePath` (threads, `config.toml`, skills), substituindo locks compartilhados (`mcp-oauth-locks`, `thread-writer-locks`, `.sqlite-maintenance.lock`) e ajustando `-c marketplaces.openai-bundled.source=...`.
- **`continuationKey`:** ambos produzem `codex:home:<sharedHomePath>`. Duas instâncias no mesmo `sharedHomePath` via `authOverlay` compartilham `continuationKey`, permitindo trocar de assinatura e retomar a mesma thread nativa.

### 2.3 Troca na Conversa (`ProviderSwitchService.ts` + `ProviderSessionTransitionPolicy.ts` + `ContextHandoffService.ts`)

Ao alterar `(instanceId, model, options)` em uma thread ativa, `decideProviderSessionTransition()` resolve uma de 5 transições determinísticas:

| Transição | Condição | Comportamento |
| --- | --- | --- |
| `reuse` | Mesma instância e mesma seleção (apenas modo de interação mudou) | Reaproveita sessão viva |
| `switch_model_in_session` | Mesma instância, adapter suporta `apply_on_next_turn` | Aplica novo modelo na sessão atual |
| `restart_and_resume` | Instância diferente, mesmo `driver` + mesmo `continuationKey` (`authOverlay`) | Reinicia processo com a nova credencial e retoma a thread nativa |
| `create_with_handoff` | Driver diferente ou `continuationKey` incompatível | `ContextHandoffService` gera resumo/delta limitado por `handoffTokenCap` e injeta no 1º turno do novo harness |
| `reject` | Instância indisponível | Bloqueia com motivo claro |

### 2.4 Menções `@` de Harness/Modelo e Delegação (`composerModelMentions.ts` + `ModelMentionChip.tsx` + `orchestrator/tools.ts`)

- **Autocomplete no `@`:** busca por prefixo de palavra (exige ≥2 caracteres para não competir com `@arquivo`, aceitando `:`, `/` e `-` como separadores). Insere token canônico `model:<instanceId>/<modelSlug>` e renderiza `ModelMentionChip` com ícone do harness + nome do modelo.
- **Orquestração via MCP (`orchestrator_capabilities` + `delegate_task`):** o agente ativo descobre instâncias/modelos disponíveis e invoca `delegate_task` passando `target: { instanceId, model, options }`, disparando um filho independente — inclusive no mesmo driver/harness do chamador.

---

## 3. Raio-X do Lilka Atual: O que Já Existe vs. Gaps

### 3.1 Matriz Comparativa

| Capacidade | Estado Atual no Lilka | Evidência no Código | Gap Principal |
| --- | --- | --- | --- |
| **Usage / Contabilidade de Assinaturas** | **Pronto (multi-registro)** | `src/server/lilka/usage/domain/entities/usage-subscription.entity.ts`, `src/client/lilka/features/usage/components/SubscriptionsManagerView.tsx` | Vincula apenas `linkedProviderId` e `linkedAcpProviderId`; falta `linkedOAuthConnectionId` para separar métricas/quotas por conta OAuth |
| **Múltiplas API Keys por provedor** | **Pronto** | `ProviderEntity.credentials` (`provider.entity.ts:20`), `ExecutionBackendEntry.credentialId` (`execution-sequence.ts:12`), `agent.repository.adapter.ts:303`, `CustomModelsSettings.tsx`, `RouterModelEditor.tsx` | Não integrado a contas OAuth nem ao seletor rápido na conversa |
| **Multi-conta OAuth (OpenAI ChatGPT / Copilot)** | **Ausente (1:1 por provedor)** | `oauth-connections.repository.adapter.ts:45-71` (`promote` faz `findOne({ providerName })`), `oauth-provider.adapter.ts:15-37`, `OAuthTab.tsx:68,117` | Entidade já tem UUID + `accountId`, e refresh já faz lock por `connection.id`, mas persistência, adapter, `AiAdapter.toAiModelConfig()`, discovery e UI travam 1 conta por provedor |
| **Multi-instância ACP/CLI + modelos descobertos** | **Parcial (apenas manual, sem catálogo persistido)** | `AcpProviderEntity` aceita múltiplos registros manuais, mas `install-from-registry.use-case.ts:24` sobrescreve por `registryId`; `test-acp-provider.use-case.ts:25-30` descarta `result.configOptions` após o teste | Falta multi-instância no Registry, `AcpProfileHomeService` (`isolated` / `auth_overlay`), login por instância (Codex/Claude/OpenCode) e persistência de `discoveredModels`/`discoveredConfigOptions` no `AcpProviderEntity` |
| **ACP como agente direto do Lilka** | **Ausente (ACP só é motor de `AgentEntity`)** | `ConversationKind` tem apenas `AGENT` e `AGENCY` (`conversation-kind.enum.ts`); `ConversationTargetScopeService` exige `AgentEntity` (`conversation-target-scope.service.ts:23`); `AgentPicker.tsx` só lista `AgentEntity` | Para conversar com um ACP ou referenciá-lo via `@`, hoje o usuário precisa criar manualmente um `AgentEntity` apontando para o `AcpProviderEntity` |
| **Troca de motor na conversa + política de `429`** | **Parcial** | `ConversationEntity.transitionLog` (`conversation.entity.ts:123`), `update-conversation.use-case.ts:60-76`, `ConversationEntity.acpOptions`, `applyModelOverride` (`agent-execution-sequence.ts:25`), `FallbackContinuationService` (`fallback-continuation.service.ts`) | Sem seletor de conta/modelo/harness no `ChatComposer`, sem máquina de transição (`restart_and_resume` / `create_with_handoff`), e sem configuração de política de limite (`429`) pelo usuário |
| **Menções `@` no Composer** | **Apenas `@arquivo`** | `PromptAssist.tsx:61-75` (`/` comando, `@` arquivo), `prompt-directive-resolver.service.ts:96-112` (`/`, `//` skill, `@` arquivo) | Sem `@agente`, sem `@harness>modelo` (ex.: `@cursor>gpt-astra-6.3`), sem chip visual inline e sem bloco de destino estruturado para o agente |
| **Orquestração cross-harness e auto-delegação** | **Bloqueada por 4 travas explícitas** | `acp-native-delegation.ts:62,64,265,269`; `generate-conversation-stream.use-case.ts:225`; `cognitive-child-stream.ts:39`; `acp-process-manager.adapter.ts:38` | Bloqueia (1) chamar o próprio agente (`target.id !== caller.id` e `agentPath`), (2) qualquer alvo sem `ToolCallPermissionKind.ADVISOR` pré-concedido, (3) qualquer subagente com motor ACP (`SUBAGENT_NATIVE_ENGINE_REQUIRED`), e (4) não reserva slots de pool ACP para filhos |
| **Card expansível inline na conversa principal** | **Parcial (estático para projeto)** | `DelegationCardPreview.tsx` (card simples só com link para conversa de projeto) e `AgentMsg.tsx:1044` (`__lilka_render: 'delegation'`), além do `SideChatsDrawer` (`SubagentPane.tsx`) | Não há card inline expansível na timeline principal com badge de harness/modelo, status em tempo real e expansão do stream/tool calls/resultado do filho |

### 3.2 Ativos do Lilka que Aceleram a Implementação

1. **`credentialId` já existe ponta a ponta:** flui por `ExecutionBackendEntry` → `AgentRepositoryAdapter.modelWithCredential()` → `DotAgentsRuntimeContextFactory.toAiModelConfig()` → `CustomModelsSettings`, `RouterModelEditor` e `DefaultCapabilityModelsPanel`.
2. **`OAuthConnectionEntity` e `OAuthTokenRefreshService` já são por-ID:** não há índice `UNIQUE(providerName)` na entidade; o refresh já usa lock `${connection.id}:${updatedAt}` e CAS.
3. **`AcpRegistryService`, `AcpProcessManager` e `AcpWarmSessionService` já existem:** o registry oficial já inclui OpenCode, Codex, Claude, Cursor, etc.; `acp-isolated-launch.ts` já implementa isolamento de `HOME` para Kiro; `AcpWarmSessionService` já gerencia `configOptions` (incluindo modelo interno do harness) e `applyConfigOption()`.
4. **Infraestrutura de sub-conversas e handoff já existe:** `ConversationEntity` já tem `parentConversationId`, `isSubagent`, `parentHistoryAccess`, `userControlled`, `transitionLog`, `acpOptions`; `FallbackContinuationService` e `ContextCheckpointService` já sintetizam texto parcial, reasoning e tool calls para retomada sem perda de contexto.
5. **Renderização inline em `AgentMsg.tsx` já tem ponto de extensão:** `parseDelegationRenderMarker` e `DelegationCardPreview.tsx` já demonstram como renderizar cards estruturados dentro da timeline de uma mensagem do assistente.

### 3.3 Blast Radius Crítico (via `spannercg`)

- **`AgentEntity` (335 callers), `ModelEntity` (253 callers), `ProviderEntity` (83 callers):** todas as alterações devem ser aditivas (campos opcionais) para preservar CLI, testes de integração e projeção portátil `.agents/`.
- **`OAuthConnectionEntity` (26 callers) e `OAuthProviderAdapter` (3 callers):** blast radius baixo e concentrado.
- **`AcpNativeDelegation` + `GenerateConversationStreamUseCase` + `SubagentExecutorAdapter`:** é o coração do desbloqueio de delegação cross-harness e auto-delegação; exige atenção redobrada a profundidade máxima, prevenção de loops infinitos e capacidade de processos ACP.

---

## 4. Adaptação Proposta ao Harness do Lilka

### 4.1 Abstração Unificadora: `ExecutionTargetRef`

Um descritor único para seleção no chat, menções `@`, agentes e delegações:

```ts
export type ExecutionTargetRef =
  | {
      kind: 'model';
      modelId: string;                 // ModelEntity.id
      credentialId?: string | null;    // ProviderCredential.id OU OAuthConnectionEntity.id
    }
  | {
      kind: 'acp';
      acpProviderId: string;           // AcpProviderEntity.id (instância do harness)
      modelSlug?: string | null;       // modelo fornecido pelo harness (ex.: "gpt-astra-6.3")
      acpOptions?: Record<string, unknown>;
    }
  | {
      kind: 'agent';
      agentId: string;                 // AgentEntity.id (customizado ou ACP direto)
      modelSlug?: string | null;       // override opcional de modelo do agente/harness
      credentialId?: string | null;    // override opcional de conta/credencial
    };
```

---

### 4.2 Frente 1 — Multi-Conta OAuth (OpenAI ChatGPT + extensível)

1. **Entidade e Repositório (`oauth-connections`):**
   - Adicionar `label?: string | null` (ex.: `"Pessoal"`, `"Trabalho"`), `isDefault: boolean` e `accountPlan?: string | null` em `OAuthConnectionEntity`.
   - Adicionar `findAllByProvider(providerName)` e `findDefaultByProvider(providerName)`.
   - Evoluir `ConnectOAuthUseCase` para aceitar `{ providerName, mode: 'add' | 'replace', replaceConnectionId?, label? }`.
   - Deduplicar apenas por `(providerName, accountId)` para não duplicar a mesma conta, permitindo múltiplas contas `openai-account` simultâneas.
   - Ajustar `OAuthConnectionsRepositoryAdapter.promote()` para operar por `id` quando `replaceConnectionId` ou refresh de uma conta existente for informado, em vez de `findOne({ providerName })`.
2. **Resolução em Runtime:**
   - Propagar `credentialId?: string` em `AiModelConfig.provider` (`ai-provider.type.ts`).
   - Corrigir `AiAdapter.toAiModelConfig()` (`ai.adapter.ts:1534`) para repassar `credentialId` (hoje só `DotAgentsRuntimeContextFactory.toAiModelConfig()` o faz).
   - Atualizar `OAuthProviderAdapter.getModelInstance(modelName, providerName, connectionId?)` para buscar `findById(connectionId)` com fallback para `findDefaultByProvider(providerName)`.
3. **Catálogo de Modelos e Usage:**
   - Em `QueryModelsUseCase`, chavear cache de sync por `connection.id` e fazer união dos modelos descobertos entre todas as contas conectadas do mesmo provedor.
   - Adicionar `linkedOAuthConnectionId?: string | null` em `UsageSubscriptionEntity` e persistir `credentialId`/`oauthConnectionId` nas chamadas de modelo (`ExecutionModelCallEntity`) para separar custos e quotas por conta.
4. **UI:**
   - `OAuthTab.tsx` passa a listar todas as contas por provedor com botão **"Adicionar outra conta"**, edição de rótulo, definição de conta padrão, status individual e desconexão por conta.
   - Seletores de credencial existentes (`CustomModelsSettings`, `RouterModelEditor`, `AgentEditor`, `DefaultCapabilityModelsPanel`) passam a listar contas OAuth quando o provedor for `openai-account`.

---

### 4.3 Frente 2 — Multi-Instância ACP/CLI + Catálogo de Modelos + ACP como Agente Direto

#### A. Multi-instância e perfis isolados (`AcpProviderEntity`)
- Adicionar campos opcionais em `AcpProviderEntity`:
  - `profileMode?: 'default' | 'isolated' | 'auth_overlay'`
  - `managedHomeDir?: string | null` (ex.: `~/.config/lilkatech/lilka/acp-profiles/<id>`)
  - `sharedHomeDir?: string | null` (usado em `auth_overlay`)
  - `continuationKey?: string | null` (ex.: `codex:home:<sharedHomePath>`)
  - `discoveredModels?: Array<{ slug: string; name: string; optionId?: string }> | null`
  - `discoveredConfigOptions?: AcpConfigOption[] | null` e `modelsDiscoveredAt?: Date | null`
- Evoluir `InstallFromRegistryUseCase` para aceitar `createNewInstance?: boolean` e `name?: string`, permitindo instalar múltiplas instâncias do mesmo `registryId` (ex.: `Codex Pessoal`, `Codex Trabalho`).
- Criar `AcpProfileHomeService`:
  - **Codex:** suporta `isolated` (`CODEX_HOME=<managedHomeDir>`) e `auth_overlay` (symlinks de histórico/config/skills para `sharedHomeDir`, isolando `auth.json` e locks exatamente como o T3).
  - **Claude Code:** `CLAUDE_CONFIG_DIR=<managedHomeDir>`.
  - **OpenCode / Cursor / Kiro / Copilot:** isolamento via `XDG_CONFIG_HOME`/`XDG_DATA_HOME` ou `HOME` dedicado por instância.
- Expandir `LoginAcpProviderUseCase` (`ACP_CLI_LOGIN_ARGS`) para cobrir `codex`, `claude-code`, `opencode`, `cursor` e `github-copilot-cli`, sempre injetando o ambiente do perfil isolado daquela instância.
- Persistir `discoveredConfigOptions` e `discoveredModels` em `AcpProviderEntity` sempre que `TestAcpProviderUseCase` ou `AcpWarmSessionService` completarem o handshake — garantindo autocomplete instantâneo de `harness>modelo` no `@`.

#### B. ACP como Agente de Primeira Classe (mantendo ACP também como motor)
Hoje um `AgentEntity` pode escolher um `AcpProviderEntity` como seu motor (`executionSequence: [{ type: 'acp', id }]`). Para permitir que **toda instância ACP também funcione diretamente como um agente nativo do Lilka**, comparamos duas arquiteturas:

| Critério | Opção A — Agente Espelho Gerenciado (`AgentType.ACP_DIRECT` + `managedAcpProviderId`) | Opção B — Alvo Polimórfico (`ConversationKind.ACP`) |
| --- | --- | --- |
| **Compatibilidade com o codebase (335 callers de `AgentEntity`)** | **Alta:** reutiliza integralmente `ConversationTargetScopeService`, `AgentPicker`, `AcpWarmSessionService`, `GenerateConversationStreamUseCase`, `UpdateConversationUseCase`, hooks, memória e histórico | **Baixa:** exige ramificar ~15+ serviços/routers que assumem `agentId: UUID` |
| **Usar ACP como motor de agente customizado** | **100% preservado:** agentes comuns continuam escolhendo qualquer `AcpProviderEntity` como motor + system prompt + skills/MCPs | 100% preservado |
| **Ciclo de vida** | Criar/renomear/excluir uma instância ACP cria/atualiza/remove seu `AgentEntity` gerenciado (`type = 'acp_direct'`, escopo global, `executionSequence = [{ type: 'acp', id }]`); a UI agrupa separadamente **"Agentes"** e **"Harnesses ACP"** | Sem registro espelho; resolução dinâmica por `targetKind` |
| **Permissões e delegação via `@`** | Todo ACP direto já possui `agentId` próprio, podendo ser selecionado no chat, trocado no meio da conversa e chamado via `@` exatamente como qualquer outro agente | Precisa de caminhos separados para `agentId` vs `acpProviderId` em todo fluxo de delegação |

**Recomendação preliminar:** **Opção A (`AgentType.ACP_DIRECT` gerenciado em 1:1 com `AcpProviderEntity`)**, por minimizar drasticamente o blast radius mantendo a semântica limpa de que *todo harness ACP é diretamente conversável e delegável como agente do Lilka*, enquanto agentes customizados continuam usando qualquer ACP como motor.

---

### 4.4 Frente 3 — Trocas na Conversa e Política de Limite (`429`/Cota) Configurável

1. **Seletor e Transição na Conversa:**
   - Adicionar `activeExecutionOverride?: ExecutionTargetRef | null` em `ConversationEntity` e um seletor compacto no `ChatComposer` para trocar conta OAuth, modelo ou instância ACP/modelo interno sem precisar criar outra conversa.
   - Implementar `ConversationEngineTransitionPolicy`:
     - **LLM → LLM / troca de conta OAuth:** `reuse` (o Lilka já detém o histórico em `MessageEntity`).
     - **Mesma instância ACP, mudou só `acpOptions.model`:** `switch_model_in_session` via `AcpWarmSessionService.applyConfigOption()`.
     - **Duas instâncias ACP com mesmo `registryId` e mesmo `continuationKey` (`auth_overlay`):** `restart_and_resume` (encerra warm session anterior, sobe com a nova credencial e retoma o `acpSessionId`).
     - **Troca entre harnesses incompatíveis (LLM ↔ ACP ou Gemini ↔ Cursor):** `create_with_handoff` usando `ContextCheckpointService` + `FallbackContinuationService` para sintetizar o contexto transposto e registrar o marcador no `ConversationEntity.transitionLog`.
2. **Política Configurável de Limite de Cota (`429` / Rate Limit):**
   - Adicionar configuração em `UserSettingsEntity` (com opção de override por agente):
     ```ts
     type RateLimitSwitchPolicy = 'manual' | 'prompt_continue' | 'auto_fallback';
     ```
     - **`manual` (padrão seguro para contas consumer):** exibe o erro de limite e deixa o usuário trocar manualmente no seletor do composer.
     - **`prompt_continue`:** detecta `isRateLimitError` (`ai.adapter.ts:1827`) ou erro de cota ACP, preserva o progresso parcial via `FallbackContinuationService` e exibe na conversa um card com seletor rápido **"Continuar com outra conta / modelo"** (1 clique para retomar exatamente de onde parou).
     - **`auto_fallback`:** aciona automaticamente a próxima credencial/motor da sequência configurada (ideal para API keys, Lilka Free ou quando o usuário explicitamente habilitar failover entre contas).

---

### 4.5 Frente 4 — Menções `@` (`@agente` e `@harness>modelo`), Orquestração com Auto-Delegação e Card Expansível Inline

#### A. Sintaxe e UX do `@` no Composer (`PromptAssist.tsx` + `PromptDirectiveResolverService`)
Ao digitar `@` no `ChatComposer`, o popup passa a oferecer resultados agrupados e ranqueados:
1. **Arquivos do projeto** (comportamento atual).
2. **Agentes do Lilka** (customizados e Harnesses ACP diretos — **incluindo o próprio agente/harness ativo na conversa**).
3. **Harness + Modelo (`harness>modelo`)**: combina cada instância ACP com seus `discoveredModels` (ex.: `cursor>gpt-astra-6.3`, `opencode>gemini-2.5-pro`, `gemini>gemini-2.5-pro`) e provedores/contas OAuth (ex.: `openai-trabalho>gpt-5.4`).
   - Busca aceita `>`, `:`, `/` ou `-` como separadores (ex.: `@cursor>gpt` ou `@gemini`).
   - Ao selecionar, insere um token canônico estruturado (ex.: `@cursor>gpt-astra-6.3` vinculado ao `ExecutionTargetRef` resolvido no draft) e exibe um **chip visual inline** com ícone do harness/agente + modelo selecionado.
- No servidor, `PromptDirectiveResolverService` reconhece os alvos mencionados antes da resolução de `@arquivo` (evitando erro `ENOENT`), preserva a leitura natural no texto do usuário e anexa um bloco estruturado `<lilka-delegation-targets>` com os IDs exatos (`kind`, `agentId`/`acpProviderId`/`modelId`, `modelSlug`, `credentialId`) e a instrução de delegação.

#### B. Desbloqueio da Orquestração Cross-Harness e Auto-Delegação
Para suportar cenários como *"Você (Gemini) atua como revisor/orquestrador e delega a implementação para `@gemini>gemini-2.5-pro` (você mesmo) ou `@cursor>gpt-astra-6.3`"*, precisamos ajustar exatamente os 4 bloqueios atuais:

1. **Remover proibição rígida de auto-delegação (`acp-native-delegation.ts:64,269`):**
   - Permitir `target.id === this.caller.id` e recorrência no `agentPath` desde que:
     - `currentDepth < maxDepth` (padrão `maxDepth = 3`, configurável até um teto seguro);
     - a delegação tenha sido autorizada por menção `@` explícita do usuário no turno ou pela política de delegação do agente;
     - o filho receba um papel claro de execução isolada (e, opcionalmente, `allowChildDelegation: false` por padrão em auto-delegação para impedir recursão infinita acidental do mesmo agente se chamando em loop).
2. **Permitir subagentes com motor ACP (`generate-conversation-stream.use-case.ts:225` e `cognitive-child-stream.ts:39`):**
   - Criar `CrossHarnessDelegationService` capaz de executar uma sub-conversa durável (`isSubagent: true`) tanto em motor LLM nativo quanto em **motor ACP** (aplicando `acpOptions: { model: target.modelSlug }` especificamente para aquela execução filha, sem alterar o agente pai).
   - Expor as tools unificadas `list_execution_targets`, `delegate_task`, `message_subagent` e `inspect_delegation` tanto para agentes nativos (`ToolSetBuilder`) quanto para agentes ACP (`AcpNativeDelegation` via MCP interno do `AcpWorkspaceBridge`).
3. **Orçamento seguro de processos ACP (`acp-process-manager.adapter.ts:38`):**
   - Hoje `maxProcesses = 8` é global e sem prioridade. Separar reserva ou eviction cooperativa de warm sessions ociosas antes de rejeitar `ACP_PROCESS_CAPACITY`, e limitar concorrência de filhos ACP simultâneos por conversa (ex.: até 3 em paralelo) com cancelamento em cascata quando o turno pai for interrompido.
4. **Autorização sem burocracia de `ADVISOR` manual por par:**
   - Hoje `AcpNativeDelegation` exige cadastro prévio de permissão `ToolCallPermissionKind.ADVISOR` entre o agente pai e cada filho no mesmo projeto.
   - Introduzir **concessão escopada ao turno via `@`**: quando o usuário menciona explicitamente `@cursor>gpt-astra-6.3` ou `@OutroAgente` na mensagem, o servidor autoriza aquele alvo específico naquele `generationRunId` (mantendo o `ADVISOR` explícito para delegações autônomas não mencionadas pelo usuário).

#### C. Card Expansível Inline na Conversa Principal
Evoluir o padrão de `DelegationCardPreview.tsx` + `AgentMsg.tsx` para um **`InlineDelegationCard`** rico dentro da timeline da mensagem principal:

- **Cabeçalho compacto (sempre visível):**
  - Ícone e rótulo exclusivamente do **harness / modelo** em uso (ex.: `Cursor · gpt-astra-6.3`, `Gemini · gemini-2.5-pro`, `OpenAI Trabalho · gpt-5.4`).
  - Status ao vivo (`executando`, `concluído`, `erro`, `cancelado`), duração e indicador de atividade.
  - Botão de expandir/recolher inline + ação de cancelar (enquanto executa).
- **Corpo expandido inline (na própria conversa principal):**
  - Prompt delegado, stream ao vivo de texto/reasoning/tool calls da execução filha (consumindo os eventos `subagent-*` / stream da conversa filha) e resultado final devolvido ao agente orquestrador.
  - Em caso de falha/limite, exibe erro estruturado e botão de retentar ou trocar conta/modelo conforme a política configurada.

---

## 5. Riscos Técnicos e Mitigações

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| **Loop infinito em auto-delegação** (ex.: Gemini chamando Gemini indefinidamente) | Explosão de tokens, processos e tempo | `maxDepth` rígido (padrão 3), `allowNestedSelfDelegation = false` por padrão no filho (o worker executa em vez de re-orquestrar) e `invocationId` idempotente |
| **Deadlock no pool de processos ACP (`maxProcesses = 8`)** | ACP pai trava esperando ACP filho que não consegue slot | Eviction automática de warm sessions `ready` ociosas ao delegar, cap de filhos ACP concorrentes por run, e `AbortSignal` propagado em cascata |
| **Conflito de locks em `auth_overlay` do Codex** | Corrupção do SQLite local do Codex CLI | Replicar o contrato de `CodexHomeLayout.ts` do T3: symlinks para estado/locks no `sharedHomeDir` e isolamento estrito de `auth.json` por instância |
| **Latência no `@` se descobrir modelos ACP sob demanda** | Autocomplete travado ao digitar | Persistir `discoveredModels`/`discoveredConfigOptions` no `AcpProviderEntity` durante `testAcpProvider` e warm sessions, com botão de refresh explícito |
| **Colisão de métricas no *Usage* entre contas do mesmo provedor** | Custos e quotas misturados | Vincular `UsageSubscriptionEntity` e `ExecutionModelCallEntity` por `oauthConnectionId` / `acpProviderId` (UUID), nunca só por `providerKey` ou e-mail |
| **Regressão nos 335 callers de `AgentEntity` e exportação `.agents/`** | Quebra em CLI, Lines e testes | Campos 100% opcionais nas entidades existentes; `AgentType.ACP_DIRECT` filtrado onde apenas agentes customizados devem aparecer |

---

## 6. Roadmap Sugerido por Fase

| Fase | Escopo | Esforço Estimado | Valor Entregue |
| --- | --- | --- | --- |
| **Fase 1 — Multi-conta OAuth** | Multi-conta `openai-account`, `credentialId` no `OAuthProviderAdapter` + correção no `AiAdapter`, UI `OAuthTab`, vínculo no *Usage* | **3–5 dias** | 2+ assinaturas OpenAI ligadas e funcionais simultaneamente |
| **Fase 2 — Multi-instância ACP + ACP como Agente** | Multi-instância no Registry, `AcpProfileHomeService` (`isolated` / `auth_overlay`), login por instância, persistência de `discoveredModels`, `AgentType.ACP_DIRECT` sincronizado | **6–8 dias** | Múltiplas instâncias de Codex/Claude/OpenCode/Cursor/Gemini utilizáveis direto como agentes ou como motor |
| **Fase 3 — Trocas na Conversa + Política Configurável de Limite** | Seletor no `ChatComposer`, `ConversationEngineTransitionPolicy` (`reuse` / `switch_model_in_session` / `restart_and_resume` / `create_with_handoff`), `RateLimitSwitchPolicy` configurável (`manual` / `prompt_continue` / `auto_fallback`) | **5–7 dias** | Trocar conta/modelo/harness sem perder contexto e reagir a `429` conforme preferência do usuário |
| **Fase 4 — Menções `@` (`@agente` e `@harness>modelo`) + Orquestração + Card Inline** | `PromptAssist` com `@agente` e `@harness>modelo` + chips visuais, desbloqueio de delegação ACP e auto-delegação segura, tools `list_execution_targets` + `delegate_task`, `InlineDelegationCard` expansível na timeline principal | **7–10 dias** | Orquestrar qualquer agente ou `cursor>gpt-astra-6.3` (inclusive a si mesmo) direto do chat com acompanhamento expansível inline |

**Total estimado:** ~3 a 4,5 semanas em 4 fases incrementais e independentemente validáveis.

---

## 7. Pontos para Confirmar Antes do `plan.md`

1. **Modelagem de ACP como agente direto:** confirmamos seguir com a **Opção A (`AgentType.ACP_DIRECT` gerenciado 1:1 por instância ACP)** — preservando 100% de compatibilidade com agentes/conversas/hooks e exibindo "Harnesses ACP" agrupados no seletor — ou prefere alvo polimórfico sem entidade espelho?
2. **Permissão de delegação via `@`:** quando você marca `@cursor>gpt-astra-6.3` ou `@OutroAgente` na mensagem, a autorização para aquele turno deve ser automática (escopada àquela execução) enquanto delegações *sem* `@` continuam exigindo permissão `ADVISOR` explícita?
3. **Auto-delegação (mesmo harness/agente chamando a si mesmo):** concorda com o guardrail padrão de `maxDepth = 3` e `allowNestedSelfDelegation = false` no worker filho (para o orquestrador revisar/validar e o filho apenas implementar, evitando loop infinito)?
