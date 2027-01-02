# Walkthrough & Validação — Conversas `settled`

## O Que Foi Implementado

### Backend, Persistência e Portabilidade `.agents/`
- **`ConversationEntity` (`src/server/lilka/conversations/domain/entities/conversation.entity.ts`)**: adicionada coluna booleana `settled` (`default: false`), reconciliada automaticamente em bancos SQLite existentes via `ensureAdditiveSqliteSchema`, sem tocar no campo legado `archived`.
- **Preservação de `updatedAt` e sincronização (`src/server/lilka/conversations/domain/services/update-conversation-state.ts`)**: `'settled'` incluído em `SHARED_FIELDS` para marcar `portableMetadataDirty`, mantendo `updatedAt` inalterado quando a edição altera exclusivamente `settled`.
- **Prioridade de ativas na paginação (`src/server/lilka/conversations/outbound/adapters/conversation.repository.adapter.ts`)**: `findAll`, `findAllHome` e `findAllByProjectId` ordenam por `{ settled: 'ASC', updatedAt: 'DESC', id: 'DESC' }`.
- **Reabertura automática (`src/server/lilka/messages/outbound/adapters/conversation.adapter.ts`)**: `touch(id)` passa `settled: false` ao atualizar atividade em novas mensagens ou respostas de agentes.
- **DTOs e tRPC**: `UpdateConversationInput`, `UpdateConversationSchema` e `ConversationListItemResponseSchema` atualizados com `settled?: boolean` e cliente regenerado via `bun run generate` (`src/client/lilka/trpc/server.ts`).
- **Portabilidade `.agents/`**: suporte a `settled: true` no frontmatter YAML em `portable-zed-history.codec.ts`, `portable-database-history-projector.service.ts`, `portable-database-history-importer.service.ts` (com fallback seguro por `hasColumn`) e `home-dotagents-conversation.service.ts` (`~/.agents`).

### Frontend, Toast e i18n
- **Toast com botão de ação (`Toast.tsx`, `Toast.module.css`, `ToastProvider.tsx`)**: suporte retrocompatível a `action?: { label, onClick }` permitindo **Desfazer** direto no toast.
- **Escopo exclusivo Work + Home (`ChatPage.tsx`, `ChatSidebar.tsx`, `ChatSidebar.module.css`, `ChatActionsMenu.tsx`)**:
  - `settleEnabled` habilitado exclusivamente quando `Boolean(projectScope || homeMode)`.
  - Botão de ação rápida no hover da linha (`CircleCheck` para settle, `Refresh` para reabrir) + opção no menu `···`.
  - Conversas `settled` ocultadas por padrão da lista ativa, acessíveis por toggle discreto no rodapé com contador e banner no topo para voltar às ativas.
  - Atualização otimista no cache tRPC com rollback em erro, saída automática para rascunho limpo ao marcar a conversa ativa como `settled` e toast com **Desfazer**.
- **Harness > Conversas (`HarnessConversationsContent.tsx`)**: mantém todo o histórico visível e exibe badge discreto `Settled` nas conversas finalizadas.
- **i18n (`en.ts`, `pt.ts`, `es.ts`)**: paridade completa de todas as novas chaves `chat.settle.*` e `chat.unsettle.*`.

## Evidências de Validação

- **Biome lint/format nos 28 arquivos da entrega**: `0 erros`.
- **Testes isolados de cliente (5 arquivos, 8 casos)**: `8 pass / 0 fail` — incluindo `chat-sidebar-settled.dom.test.tsx`, `toast-action.dom.test.tsx`, `thread-row-menu.test.ts`, `conversation-row.dom.test.tsx` e `chat-sidebar-draft.dom.test.tsx`.
- **Testes unitários e integração de servidor (14 arquivos, 67 casos)**: `67 pass / 0 fail` — incluindo `conversation-lifecycle.test.ts`, `home-conversations-isolation.test.ts`, `portable-zed-history.codec.test.ts`, `portable-history-sharing.integration.test.ts` e `side-chats.integration.test.ts`.
- **TypeScript (`tsc --noEmit`)**: `0 erros` nos arquivos da entrega (os erros restantes no workspace pertencem a alterações paralelas em andamento de `multi-account-harness-orchestration` em `PromptAssist.tsx`, `ExecutionRecoveryTab.tsx`, `cross-harness-delegation.service.ts`, `generate-conversation-stream.use-case.ts`, `generate-task-step-message.use-case.ts`, `acp-stream.adapter.ts` e `ai.adapter.ts`).
