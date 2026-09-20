# Agents

## 1. Propósito

Define e persiste **agentes de IA** — entidades de comportamento com prompt, sequência de execução (modelos LLM ou backends ACP), modos de capacidade (tools/skills/MCPs em `direct` ou `discovery`), permissões e bindings opcionais a Knowledge Labs. Agentes com `behaviorKey` são gerenciados pelo hub de System Behaviors e ficam ocultos do Workshop.

## 2. Entidades principais

**`AgentEntity`** (`agents/domain/entities/agent.entity.ts`):

- Identidade: `id`, `name`, `description`, `type` (`INTERNAL`, `ACP`, `SYSTEM`, etc.)
- Comportamento: `systemPrompt`, `executionSequence` (fila ordenada de backends LLM/ACP), `contextStrategy`, `toolExecutionMode`
- Capacidades: `toolUseMode`, `skillUseMode`, `mcpUseMode` (`AgentCapabilityMode`)
- Injeção de contexto: `injectSkillMarkdown`, `injectKnowledgeContext` (opt-in, default `false`)
- ACP: `acpCommand`, `acpArgs`, `acpEnv`, `acpOptions`, relação `acpProvider`
- Relações: `model`, `toolCallPermissions`, skills (M:N), `knowledgeLabBindings`
- Sistema: `behaviorKey` (nullable — marca agentes owned por behaviors), `projectId` via links de projeto

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryAgents` | Query | Lista agentes globais (exclui `behaviorKey`) |
| `queryAgentsByProject` | Query | Lista agentes de um projeto |
| `queryAgentById` | Query | Busca agente por ID |
| `queryAgentsByIds` | Query | Busca múltiplos agentes |
| `createAgent` | Mutation | Cria agente |
| `updateAgent` | Mutation | Atualiza agente (bloqueado se `behaviorKey`) |
| `deleteAgent` | Mutation | Remove agente |
| `copyAgentToProject` | Mutation | Copia agente para outro projeto (com relatório de permissões remapeadas) |

## 4. Fluxos de execução

1. **CRUD no Workshop/Console** — cliente chama mutations; use-cases validam conflitos de nome e escopo de projeto.
2. **Execução em chat** — `MessagesModule` resolve agente via `AgentContract`, monta tool set conforme modos de capacidade e `toolCallPermissions`.
3. **Copy cross-project** — `CopyAgentToProjectUseCase` copia comportamento e permissões, remapeia IDs de tools/MCPs locais e reseta campos project-owned.
4. **Behaviors** — agentes com `behaviorKey` são criados/atualizados apenas por `SystemBehaviorsModule`.

## 5. Integrações com outros módulos

| Módulo | Contrato / relação |
|--------|-------------------|
| Messages | `AgentContract` — resolução em geração de conversa |
| Tool Call Permissions | FK `toolCallPermissions` |
| Skills | relação M:N |
| Knowledge Labs | `AgentKnowledgeLabBindingEntity` |
| Models / ACPs | `executionSequence`, `model`, `acpProvider` |
| Projects | link/unlink via `ProjectsModule` |
| System Behaviors | ownership via `behaviorKey` |

## 6. Arquivos-chave

- `src/server/lilka/agents/agents.module.ts`
- `src/server/lilka/agents/inbound/routers/agent.router.ts`
- `src/server/lilka/agents/domain/entities/agent.entity.ts`
- `src/server/lilka/agents/domain/use-cases/` — create, update, delete, copy, query
- `src/server/lilka/agents/outbound/adapters/agent.repository.adapter.ts`
