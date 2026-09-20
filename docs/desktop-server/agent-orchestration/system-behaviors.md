# System Behaviors

## 1. Propósito

Gerencia **comportamentos de sistema** — pipelines automáticos (compactação de contexto, extração de memória, etc.) com toggles globais/por projeto, prompts editáveis, steps configuráveis e triggers cron. Cria e possui agentes/agencies via `behaviorKey`.

## 2. Entidades principais

**`SystemBehaviorSettingEntity`** (`system-behaviors/domain/entities/system-behavior-setting.entity.ts`):

- `behaviorKey` — identificador estável (ex.: `context-compression`, `memory-extraction`)
- `projectId` — null = global, UUID = override por projeto
- `enabled`, `prompts`, `sharedPrompt`, `steps`, `promptRevision`
- Relação com agent/agency owned (`agentId`, `ownedAgencyId`)

Tipos de behavior (`SystemBehaviorKey`): `agent-less` ou `agency-backed`.

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `querySystemBehaviors` | Query | Lista behaviors (escopo global ou projectId) |
| `queryCompressionPromptAlternatives` | Query | Alternativas de prompt de compactação |
| `updateSystemBehavior` | Mutation | Atualiza enabled/prompts (optimistic lock via `expectedRevision`) |
| `restoreSystemBehavior` | Mutation | Restaura defaults do projeto |
| `updateBehaviorTrigger` | Mutation | Cron/timezone/active do trigger |
| `updateBehaviorSharedPrompt` | Mutation | Prompt compartilhado |
| `updateBehaviorSteps` | Mutation | Steps do pipeline (1–20) |
| `generateActivityMessage` | Mutation | Gera mensagem de atividade para um run |

## 4. Fluxos de execução

1. **Listagem no Harness/Behaviors hub** — `SystemBehaviorService.list` merge global + override de projeto.
2. **Toggle** — desabilitar behavior impede triggers e execuções associadas (`disabledEffect` documentado por key).
3. **Execução** — behaviors agency-backed disparam tasks; agent-less usam agentes owned diretamente via Messages.
4. **Activity messages** — `ActivityMessageService` gera texto de progresso para UI.

## 5. Enriquecimento pré-turno (turn-enrichment hooks)

- **`BehaviorHookKey` `turn-enrichment`**: bindings nativos em `UserPromptSubmit` (desligados por default).
- **`PreContextInjectionService`**: executa handlers **`command`** / **`mcp_tool`** síncronos (`async: false`), faz merge via `mergeHookContexts` e injeta em `conversationContext` antes do loop principal.
- Saída de command/MCP: JSON `{"additionalContext":"..."}` ou texto plano (ver `parseHookCommandOutput`).
- Matcher **`agent:<uuid>`** restringe o hook a um agente.
- Não usa `BehaviorAgencyRunner` no hot path (evita latência/loops).

## 6. Tool routing — deny/allow por projeto

- Prompts em **`tool-routing`**: `deniedToolNames`, `allowedToolNames` (CSV ou linhas).
- Projetados em `CognitivePolicy.toolFilter` e aplicados em `tool-set-builder`, `ai.adapter` (candidatos JEV) e validação pós-`tool_selection`.
- **`decisionModelId: @jev`** resolve para o decision model JEV seedado na instalação.

## 7. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents / Agencies | recursos owned (`behaviorKey`) |
| Triggers | cron de behaviors |
| Messages | execução de agentes de behavior |
| Memories | behaviors de extração/histórico |
| Projects | overrides por projeto |

## 8. Runtime por agente (v1)

- **Canônico no projeto**: composição v0 via `ProjectRuntimeContextPolicyService` + snapshots em `SystemBehaviorSettingEntity` (`projectId`).
- **Exceções por agente (MVP)**: coluna esparsa `runtimeBehaviorOverrides` (`enabled` / `prompts` por `RuntimeContextBehaviorKey`), merge **projeto → agente** antes de `applyProjectRuntimeContextPolicy`. **`agent.cognitivePolicy` permanece null** no persistido.
- **Fora do pack**: `engine-denylist`, behaviors agency-backed pós-turno, infra (`context-compression`, etc.). Escopo fino pré-turno: hooks `turn-enrichment` com matcher `agent:<uuid>`.
- **UI**: Harness → Comportamentos → aba **Agentes** (tabela + painel compacto); Workshop → agente → **Runtime**. Perfis nomeados (ex. Operador JEV) referenciam o mesmo subset de keys — não replicar os ~15 painéis do hub de projeto.

## 9. Arquivos-chave

- `src/server/lilka/system-behaviors/system-behaviors.module.ts`
- `src/server/lilka/system-behaviors/inbound/routers/system-behavior.router.ts`
- `src/server/lilka/system-behaviors/application/services/system-behavior.service.ts`
- `src/server/lilka/system-behaviors/application/services/activity-message.service.ts`
- `src/server/shared/types/system-behavior.ts` — keys e schema
