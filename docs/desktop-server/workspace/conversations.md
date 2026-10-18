# Conversations

## 1. Propósito

Persiste **threads de chat** — conversas vinculadas a projeto e agente/alvo, com metadados de título e checkpoints de contexto.

## 2. Entidades principais

**`ConversationEntity`** (`conversations/domain/entities/conversation.entity.ts`):

- `id`, `projectId`, `title`, `targetId` (agentId)
- Timestamps. A coluna `archived` permanece apenas para compatibilidade de leitura/importação do histórico; arquivar/restaurar chats não é mais uma operação suportada. Registros legados aparecem na listagem normal.
- Relação com `MessageEntity` e generation runs

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryConversations` | Query | Lista por projeto/filtros |
| `queryConversationById` | Query | Detalhe |
| `createConversation` | Mutation | Cria conversa |
| `updateConversation` | Mutation | Atualiza título/metadados |
| `deleteConversation` | Mutation | Remove |

## 4. Fluxos de execução

1. Usuário inicia chat → `createConversation` com agente selecionado.
2. Mensagens geradas via `MessagesModule`; conversa recebe auto-ingest opcional no default Knowledge Lab após memória.
3. Compactação de contexto atualiza checkpoints referenciados pela conversa.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Messages | geração e persistência |
| Projects | FK `projectId`, add/remove |
| Knowledge Labs | `ConversationAutoIngestAdapter` |
| Memories | pós-conversa extraction |
| Execution Traces | runs por conversationId |

## 6. Arquivos-chave

- `src/server/lilka/conversations/conversations.module.ts`
- `src/server/lilka/conversations/inbound/routers/conversation.router.ts`
- `src/server/lilka/conversations/domain/entities/conversation.entity.ts`
- `src/server/lilka/conversations/domain/use-cases/`
