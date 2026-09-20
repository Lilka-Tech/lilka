# Messages

## 1. Propósito

Orquestra **geração de conversas** — streaming de respostas de agentes (LLM interno, ACP, advisor, subagent), compactação de contexto, runs de geração e atualização de mensagens. É o hub central de execução de IA no chat.

## 2. Entidades principais

- **`MessageEntity`** — mensagens persistidas (role, parts, metadata)
- **`ConversationGenerationRunEntity`** — run ativo/histórico de geração por conversa
- **`ConversationCompactionEntity`** — checkpoints de compactação de contexto

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `startConversationGeneration` | Mutation | Inicia run de geração (agentId, prompt, attachments) |
| `subscribeConversationGeneration` | Subscription | Stream de chunks do run |
| `cancelConversationGeneration` | Mutation | Cancela run ativo |
| `respondAcpUserPrompt` | Mutation | Responde prompt interativo do ACP |
| `queryActiveConversationGeneration` | Query | Run ativo por conversationId |
| `queryLatestConversationGeneration` | Query | Último run da conversa |
| `compactConversationContextNow` | Mutation | Compactação manual de contexto |
| `queryActiveConversationGenerations` | Query | Runs ativos em batch |
| `queryConversationGenerationRun` | Query | Detalhe de um run |
| `queryConversationGenerationRunsByAgent` | Query | Histórico por agente |
| `updateMessage` | Mutation | Edita mensagem persistida |
| `queryHasGithubPrCapability` | Query | Verifica capability de PR GitHub |
| `subscribeTaskMessageStream` | Subscription | Stream de mensagens em tasks |

No client: `trpc.messageRouter.*` — fluxo de chat = `startConversationGeneration` (mutation) + `subscribeConversationGeneration` (subscription).

## 4. Fluxos de execução

1. **Chat send** — cliente chama `startConversationGeneration` → `ConversationGenerationRunService` prepara contexto (`PrepareConversationContextUseCase`), injeta Knowledge (`KnowledgeContextAdapter`) e Memory (`MemoryContextAdapter`), monta tools (`ToolSetBuilderAdapter`) e executa via AI/ACP/advisor/subagent adapters.
2. **Streaming** — eventos emitidos para subscription; replay via `ConversationGenerationSubscribeGuardService`.
3. **Compactação** — behavior `context-compression` ou ação manual via `compactConversationContextNow`.
4. **ACP prompts** — `respondAcpUserPrompt` desbloqueia execução quando ACP solicita input.

## 5. Integrações com outros módulos

| Módulo | Adapter / contrato |
|--------|-------------------|
| Agents | `AgentContract`, capability resolver |
| Tools / Skills / MCPs | `ToolSetBuilderAdapter` |
| Knowledge Labs | `KnowledgeContextAdapter` |
| Memories | `MemoryContextAdapter` |
| Conversations | FK e contexto |
| ACPs | `AcpStreamAdapter`, `AcpProcessManagerAdapter` |
| Execution Traces | journal de execução |
| Tasks | `SubagentExecutorAdapter`, task message stream |

## 6. Arquivos-chave

- `src/server/lilka/messages/messages.module.ts`
- `src/server/lilka/messages/inbound/routers/message.router.ts`
- `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts`
- `src/server/lilka/messages/domain/services/conversation-generation-run.service.ts`
- `src/server/lilka/messages/outbound/adapters/` — ai, acp, tool-set-builder, advisor, subagent
