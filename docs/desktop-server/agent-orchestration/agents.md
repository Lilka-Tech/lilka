# Agents

## 1. Propósito

Define e persiste **agentes de IA** — entidades com prompt, seleção de Engine, Action Surface e descoberta de capacidades (tools/skills/MCPs), permissões e bindings opcionais a Knowledge Labs. Hooks de Agent configuram extensões no ciclo de vida comum.

## 2. Entidades principais

**`AgentEntity`** (`agents/domain/entities/agent.entity.ts`):

- Identidade: `id`, `name`, `description`, `type` (`INTERNAL`, `ACP`, `SYSTEM`, etc.)
- Comportamento: `systemPrompt`; a seleção de Engine e os Hooks autorizados governam a execução. `executionSequence`, `contextStrategy` e `toolExecutionMode` permanecem como dados legados para migração.
- Action Surface: `actionSurface` persiste providers habilitados, máximo de ações/passos e timeout de discovery. Valor `null` usa defaults explícitos mostrados no editor.
- Capacidades: permissões de tools, skills e MCPs continuam sendo a autoridade de acesso. Entrega ao LLM é **sempre** via proxies de discovery (`progressive`); `toolUseMode`, `skillUseMode` e `mcpUseMode` persistem apenas como campos legados normalizados para `progressive` na escrita e na migration de boot.
- Contexto: ações de Hook selecionam instruções, Knowledge e memória; os antigos flags de injeção permanecem apenas para migração.
- **Generative UI:** `generativeUiEnabled` (opt-in) instrui o modelo a emitir A2UI v0.9 em blocos ` ```a2ui-jsonl ` na resposta textual, sem tool dedicada nem alteração ao fluxo `choice`.
- ACP: `acpCommand`, `acpArgs`, `acpEnv`, `acpOptions`, relação `acpProvider`
- Relações: `model`, `toolCallPermissions`, skills (M:N), `knowledgeLabBindings`
- Escopo: `scopeType`, `scopeProjectId` e vínculos de projeto

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryAgents` | Query | Lista agentes globais |
| `queryAgentsByProject` | Query | Lista agentes de um projeto |
| `queryAgentById` | Query | Busca agente por ID |
| `queryAgentsByIds` | Query | Busca múltiplos agentes |
| `createAgent` | Mutation | Cria agente |
| `updateAgent` | Mutation | Atualiza agente |
| `deleteAgent` | Mutation | Remove agente |
| `copyAgentToProject` | Mutation | Copia agente para outro projeto (com relatório de permissões remapeadas) |

## 4. Fluxos de execução

1. **CRUD no Workshop/Console** — cliente chama mutations; use-cases validam conflitos de nome e escopo de projeto.
2. **Execução em chat** — `MessagesModule` resolve agente via `AgentContract`, resolve executores conforme `toolCallPermissions`, configura os providers e executa o ciclo observar → descobrir → surface → choice → executar. System 2 pode gerar campos declarados após escolher a ação.
3. **Copy cross-project** — `CopyAgentToProjectUseCase` copia comportamento e permissões, remapeia IDs de tools/MCPs locais e reseta campos project-owned.
4. **Hooks** — ações de Agent usam a configuração validada do escopo e o Engine do Agent selecionado.

## 5. Integrações com outros módulos

| Módulo | Contrato / relação |
|--------|-------------------|
| Messages | `AgentContract` — resolução em geração de conversa |
| Tool Call Permissions | FK `toolCallPermissions` |
| Skills | relação M:N |
| Knowledge Labs | `AgentKnowledgeLabBindingEntity` |
| Engines / Models / ACPs | Engine selecionado e referências legadas de backend usadas na migração |
| Projects | link/unlink via `ProjectsModule` |
| Hooks | configuração de Agent e plano efetivo de execução |

## 6. Arquivos-chave

- `src/server/lilka/agents/agents.module.ts`
- `src/server/lilka/agents/inbound/routers/agent.router.ts`
- `src/server/lilka/agents/domain/entities/agent.entity.ts`
- `src/server/lilka/agents/domain/use-cases/` — create, update, delete, copy, query
- `src/server/lilka/agents/outbound/adapters/agent.repository.adapter.ts`
