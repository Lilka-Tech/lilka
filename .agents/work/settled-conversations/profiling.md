# Profiling — Conversas `settled` (Projeto Work & Home Lilkagent)

## Contexto do Domínio

O Lilka gerencia conversas em duas superfícies principais de chat interativo que compartilham o mesmo núcleo de UI (`ChatPage` + `ChatConversationList`):

- **Work do Projeto (`ProjectWorkPage`)**: renderiza `<ChatPage projectScope={scope} conversationListPlacement="external" />` e faz portal de `<ChatConversationList />` na seção `conversations` do painel lateral direito (`WorkspaceFilesPanel`).
- **Home (`HomePage`)**: chat dedicado ao `lilkagent` global; renderiza `<ChatPage homeMode openInLocalDraft />`, exibindo `<ChatSidebar />` (invólucro de `<ChatConversationList />`) à esquerda.

Outras superfícies (`Harness > Conversas`, `HarnessOverviewContent`, `LogsPage`, `CodeChatPanel`, `TriggersView`, `ConversationProcessingPanel`) também consomem `queryConversations`, mas representam histórico administrativo, diagnóstico ou seleção de contexto e não devem ocultar conversas finalizadas.

## Levantamento Técnico (Fonte da Verdade)

### 1. Persistência SQLite e TypeORM

- **Entidade**: `src/server/lilka/conversations/domain/entities/conversation.entity.ts` (`ConversationEntity`).
- **Campo legado `archived`**: existe coluna `archived` na tabela `conversation_entity`, mas mutações para `archived` são explicitamente rejeitadas em `UpdateConversationUseCase` (`src/server/lilka/conversations/domain/use-cases/update-conversation.use-case.ts:29`) e validadas pelo teste `test/unit/server/lilka/modules/conversations/domain/use-cases/conversation-lifecycle.test.ts:139`. Criar uma coluna booleana dedicada `settled` (`default: false`) evita conflito com o legado e modela exatamente o domínio solicitado.
- **Migração aditiva automática**: `src/server/lilka/bootstrap/initialize-lilka-data-source.ts` (`ensureAdditiveSqliteSchema`) inspeciona `PRAGMA table_info(...)` e aplica `ALTER TABLE "conversation_entity" ADD COLUMN ... NOT NULL DEFAULT (0)` sem recriar tabelas em bancos SQLite existentes.
- **Ordenação e limite de listagem**: `src/server/lilka/conversations/outbound/adapters/conversation.repository.adapter.ts` usa `take: options?.limit ?? 100` e `order: { updatedAt: 'DESC', id: 'DESC' }`. Ordenar por `{ settled: 'ASC', updatedAt: 'DESC', id: 'DESC' }` garante que conversas ativas nunca sejam empurradas para fora da janela de 100 itens por conversas antigas marcadas como `settled`.
- **Preservação de `updatedAt` em `updateConversationState`**: `src/server/lilka/conversations/domain/services/update-conversation-state.ts` sempre recalcula `updatedAt = Math.max(Date.now(), priorActivity + 1)` e marca `portableMetadataDirty` apenas para `SHARED_FIELDS`. Se marcar/desmarcar `settled` avançasse `updatedAt`, conversas antigas saltariam para o bucket "Hoje" ao serem consultadas ou desfeitas. Deve-se incluir `'settled'` em `SHARED_FIELDS` e preservar `current.updatedAt` quando a edição alterar exclusivamente `settled`.

### 2. Reabertura Automática por Nova Atividade

- Toda nova mensagem de usuário e conclusão de execução no fluxo de mensagens passa por `GenerateConversationStreamUseCase` (`src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:402,1345,1511`), que invoca `this.conversationService.touch(conversationId)`.
- `ConversationAdapter.touch(id)` (`src/server/lilka/messages/outbound/adapters/conversation.adapter.ts:48-53`) delega para `updateConversationUseCase.execute({ id, updatedAt: new Date() })`.
- Passar `settled: false` dentro de `touch(id)` reabre automaticamente qualquer conversa `settled` quando há nova mensagem ou resposta de agente, sem sujar `portableMetadataDirty` nas conversas que já estavam com `settled === false` (pois `updateConversationState` compara `data[field] !== current[field]`).

### 3. Projeção e Hidratação Portátil (`.agents/`)

O Lilka adota `.agents/` como fonte portátil de histórico tanto em projetos quanto na Home (`~/.agents`):

- **Codec Markdown**: `src/server/lilka/harness/history/portable-zed-history.codec.ts` (`PortableConversationFrontmatter`, `serializePortableConversationMarkdown`, `parsePortableConversationMarkdown`). Emitir `settled: true` no frontmatter YAML apenas quando verdadeiro e ler `Boolean(frontmatter.settled)` no parse mantém compatibilidade retroativa total.
- **Projetor de projeto**: `src/server/lilka/harness/history/portable-database-history-projector.service.ts:52,111` faz `SELECT ... FROM conversation_entity` e serializa o frontmatter.
- **Importador de projeto**: `src/server/lilka/harness/history/portable-database-history-importer.service.ts:73-97` faz `INSERT ... ON CONFLICT(id) DO UPDATE` direto via SQL.
- **Serviço Home (`~/.agents`)**: `src/server/lilka/conversations/application/services/home-dotagents-conversation.service.ts:122-141,183-196` hidrata e projeta conversas da Home (`projectId === null`).

### 4. Contrato tRPC e Codegen

- `src/server/lilka/conversations/domain/types/update-conversation.input.ts` e `src/server/lilka/conversations/inbound/dtos/conversation.dto.ts` definem `UpdateConversationSchema` e `ConversationListItemResponseSchema` (estendido por `ConversationResponseSchema`).
- O cliente tRPC gerado vive em `src/client/lilka/trpc/server.ts` e é sincronizado por `bun run generate` (validado em CI por `bun run generate:check`).

### 5. Camada de UI, Toast e i18n

- **Lista compartilhada**: `src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx` (`ChatConversationList`, `ConversationRow`, `ConversationRowMenu`, `rowActionItems`).
- **Orquestração**: `src/client/lilka/features/chat/ChatPage.tsx` (`handleSidebarConversationAction`, `renderSidebar`, `useConversations`, `useProjectConversations`).
  - `projectScope` identifica o Work do projeto; `homeMode` identifica a Home (`lilkagent`).
  - `HomePage.tsx:48` calcula `hasNoHomeConversations = !isLoadingConversations && homeConversations.length === 0`. Mantendo todas as conversas no retorno de `queryConversations`, marcar todas as conversas da Home como `settled` não faz reaparecer a tela de boas-vindas de primeiro acesso.
- **Ações no hover e menu `···`**: `ConversationRow` já possui `.lk-conversation-row__menu-anchor` com botões `.rowQuickLink` no hover ao lado do menu `···`. Ativar os controles apenas quando `settleEnabled={Boolean(projectScope || homeMode)}` garante escopo exclusivo e preserva os testes existentes de `ChatSidebar` (`thread-row-menu.test.ts` e `conversation-row.dom.test.tsx`).
- **Toast com Desfazer**: `src/client/lilka/components/molecules/Toast/Toast.tsx` e `ToastProvider.tsx` ainda não possuem suporte a botão de ação (`action?: { label: string; onClick: () => void }`). Estender `Toast` e `ToastApi` de forma retrocompatível habilita o "Desfazer" imediato.
- **Harness > Conversas**: `src/client/lilka/features/projects/harness/sections/HarnessConversationsContent.tsx` lista todo o histórico do projeto e receberá um badge discreto quando `conversation.settled === true`.
- **Ícones existentes**: `src/client/lilka/components/atoms/Icon/iconMap.ts` já expõe `CircleCheck` (settle) e `Refresh` (reabrir/unsettle).
- **i18n**: catálogos `en.ts`, `pt.ts` e `es.ts` em `src/client/lilka/i18n/`.

## Decisões Alinhadas com o Usuário

1. **Gatilho**: ação rápida no hover da linha (ícone discreto ao lado do menu `···`) + opção no menu `···`.
2. **Consulta e reversão**: toggle discreto na lista para alternar/exibir as conversas `settled` (com ação de reabrir) + toast com botão **Desfazer**.
3. **Nova atividade**: enviar nova mensagem ou receber nova atividade de agente reabre automaticamente a conversa (`settled: false`).
4. **Escopo**: exclusivo da listagem de conversas do Work do projeto e da sidebar da Home (`lilkagent`); `Harness > Conversas` continua listando todo o histórico com badge discreto quando `settled`.
