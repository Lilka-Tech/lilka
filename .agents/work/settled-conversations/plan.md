# Plano de Implementação — Conversas `settled`

## Objetivo

Permitir marcar conversas finalizadas como **`settled`** exclusivamente na listagem de conversas do Work de projetos e no chat da Home (`lilkagent`), removendo-as da visão ativa sem perdê-las, com consulta sob demanda via toggle discreto, toast com **Desfazer**, reabertura automática diante de nova atividade e persistência completa em SQLite e `.agents/`.

## Arquitetura do Fluxo

```mermaid
flowchart LR
  UI["ChatConversationList (Work & Home)"] -->|hover / menu ⋯| ChatPage["ChatPage"]
  ChatPage -->|updateConversation({ id, settled })| TRPC["ConversationRouter (tRPC)"]
  TRPC --> UC["UpdateConversationUseCase"]
  UC --> State["updateConversationState\n(preserva updatedAt, suja portableMetadata)"]
  State --> DB["SQLite conversation_entity.settled"]
  UC -->|Home: projectId=null| HomeFS["~/.agents/.../conversations/*.md"]
  ChatPage -->|Project: markDirtyAndSchedule| ProjFS[".agents/.../conversations/*.md"]
  Msg["GenerateConversationStreamUseCase"] -->|touch(id)| Adapter["ConversationAdapter\n({ settled: false, updatedAt })"]
  Adapter --> UC
```

---

## Fase 1 — Persistência, Domínio, Auto-reabertura e Portabilidade `.agents/`

### 1.1 Entidade, Estado e Repositório
- **[MODIFY] `src/server/lilka/conversations/domain/entities/conversation.entity.ts`**
  - Adicionar coluna booleana `settled`:
    ```ts
    @Column({ type: 'boolean', default: false })
    settled!: boolean;
    ```
  - Manter `archived` intacto para não quebrar contratos legados.
- **[MODIFY] `src/server/lilka/conversations/domain/services/update-conversation-state.ts`**
  - Incluir `'settled'` em `SHARED_FIELDS` para disparar `portableMetadataDirty` e `portableMetadataUpdatedAt`.
  - Quando a mutação alterar exclusivamente `settled` (sem `updatedAt` nem outros campos), manter `updatedAt = current.updatedAt` para não mover conversas antigas para o bucket "Hoje".
- **[MODIFY] `src/server/lilka/conversations/outbound/adapters/conversation.repository.adapter.ts`**
  - Atualizar `order` em `findAll`, `findAllHome` e `findAllByProjectId` para `{ settled: 'ASC', updatedAt: 'DESC', id: 'DESC' }`, garantindo que conversas ativas sempre tenham prioridade dentro do limite padrão da consulta.

### 1.2 Casos de Uso, DTOs e Contrato tRPC
- **[MODIFY] `src/server/lilka/conversations/domain/types/update-conversation.input.ts`**
  - Adicionar `settled?: boolean;`.
- **[MODIFY] `src/server/lilka/conversations/inbound/dtos/conversation.dto.ts`**
  - Adicionar `settled: z.boolean().optional()` em `UpdateConversationSchema` e `ConversationListItemResponseSchema`.
- **[MODIFY] `src/server/lilka/messages/outbound/adapters/conversation.adapter.ts`**
  - Em `touch(id)`, chamar `this.updateConversationUseCase.execute({ id, settled: false, updatedAt: new Date() })` para reabrir automaticamente conversas `settled` ao enviar nova mensagem ou receber nova atividade de agente.
- **Regenerar artefatos tRPC**: executar `rtk bun run generate` para atualizar `src/client/lilka/trpc/server.ts`.

### 1.3 Projeção e Importação `.agents/` (Projetos e Home)
- **[MODIFY] `src/server/lilka/harness/history/portable-zed-history.codec.ts`**
  - Adicionar `settled?: boolean` em `PortableConversationFrontmatter`.
  - Emitir `settled: true` no frontmatter YAML apenas quando `Boolean(doc.metadata.settled)` for verdadeiro; ler `Boolean(frontmatter.settled)` em `parsePortableConversationMarkdown`.
- **[MODIFY] `src/server/lilka/harness/history/portable-database-history-projector.service.ts`**
  - Incluir `settled` no `SELECT` de `conversation_entity` e repassar `settled: Boolean(conversation.settled)` ao `writeConversationMarkdown`.
- **[MODIFY] `src/server/lilka/harness/history/portable-database-history-importer.service.ts`**
  - Incluir `settled` no `INSERT INTO conversation_entity (...)` e no `ON CONFLICT(id) DO UPDATE SET settled = excluded.settled`.
- **[MODIFY] `src/server/lilka/conversations/application/services/home-dotagents-conversation.service.ts`**
  - Hidratar `settled: Boolean(parsed.metadata.settled)` em `performSync` e serializar `settled: Boolean(conversation.settled)` em `projectHomeConversation`.

---

## Fase 2 — Toast com Ação "Desfazer" e i18n

### 2.1 Extensão Retrocompatível do Toast
- **[MODIFY] `src/client/lilka/components/molecules/Toast/Toast.tsx`**
  - Adicionar `action?: { label: string; onClick: () => void }` em `ToastProps`.
  - Renderizar botão discreto ao lado da mensagem que executa `action.onClick()` e fecha o toast.
- **[MODIFY] `src/client/lilka/components/molecules/Toast/Toast.module.css`**
  - Estilizar `.actionButton` com tokens do design system (`--lk-r-sm`, contraste coerente com o tom do toast, foco visível).
- **[MODIFY] `src/client/lilka/components/molecules/Toast/ToastProvider.tsx`**
  - Permitir segundo argumento como `number | { duration?: number; action?: ToastAction }` em `show`, `info`, `success`, `error`, preservando 100% da assinatura atual.

### 2.2 Catálogos de Tradução (`en`, `pt`, `es`)
- **[MODIFY] `src/client/lilka/i18n/en.ts`**, **`pt.ts`**, **`es.ts`**
  - Adicionar chaves com paridade completa entre os três idiomas:
    - `chat.settle.action` ("Mark as settled" / "Marcar como settled" / "Marcar como settled")
    - `chat.settle.description` ("Hide from active list without deleting" / "Ocultar da lista ativa sem excluir" / "Ocultar de la lista activa sin eliminar")
    - `chat.unsettle.action` ("Reopen conversation" / "Reabrir conversa" / "Reabrir conversación")
    - `chat.unsettle.description` ("Return to active conversations" / "Voltar para conversas ativas" / "Volver a conversaciones activas")
    - `chat.settle.toast` ("Conversation marked as settled." / "Conversa marcada como settled." / "Conversación marcada como settled.")
    - `chat.unsettle.toast` ("Conversation reopened." / "Conversa reaberta." / "Conversación reabierta.")
    - `chat.settle.undo` ("Undo" / "Desfazer" / "Deshacer")
    - `chat.settle.error` ("Could not update conversation status." / "Não foi possível atualizar o status da conversa." / "No se pudo actualizar el estado de la conversación.")
    - `chat.settle.toggleShow` ("Show settled ({count})" / "Mostrar settled ({count})" / "Mostrar settled ({count})")
    - `chat.settle.toggleHide` ("Back to active" / "Voltar às ativas" / "Volver a activas")
    - `chat.settle.header` ("Settled ({count})" / "Settled ({count})" / "Settled ({count})")
    - `chat.settle.badge` ("Settled" / "Settled" / "Settled")
    - `chat.settle.allSettled` ("All conversations are settled." / "Todas as conversas estão settled." / "Todas las conversaciones están settled.")

---

## Fase 3 — UI Exclusiva em Work do Projeto, Home (`lilkagent`) e Badge no Harness

### 3.1 `ChatConversationList` e `ConversationRow`
- **[MODIFY] `src/client/lilka/features/chat/components/ChatActionsMenu/ChatActionsMenu.tsx`**
  - Estender `ChatAction` com `'settle' | 'unsettle'`.
- **[MODIFY] `src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx`**
  - Estender `ConversationRowAction` com `'settle' | 'unsettle'`.
  - Adicionar prop opcional `settleEnabled?: boolean` (padrão `false`) em `ChatSidebarProps`.
  - **`rowActionItems`**: aceitar `{ ...activeConversationMenu, canSettle?: boolean }` (ou flag `settleEnabled`) para injetar `settle` (se `!conversation.settled`) ou `unsettle` (se `conversation.settled`) antes de `delete` apenas quando habilitado e fora de `LOCAL_DRAFT_CONVERSATION_ID`.
  - **Ação rápida no hover (`ConversationRow`)**: quando `settleEnabled && !isDraft && onConversationAction && !rail`, renderizar botão `.rowQuickLink` ao lado do menu `···`:
    - Conversa ativa → ícone `CircleCheck`, dispara `onConversationAction(conversation.id, 'settle')`.
    - Conversa settled → ícone `Refresh`, dispara `onConversationAction(conversation.id, 'unsettle')`.
    - Aplicar `data-settled={conversation.settled ? 'true' : undefined}` na `<li>` para estilo visual sutil (opacidade suavizada no estado settled).
  - **Filtragem e toggle discreto (`ChatConversationList`)**:
    - Separar `activeConversations` (`!c.settled || c.id === LOCAL_DRAFT_CONVERSATION_ID`) e `settledConversations` (`Boolean(c.settled) && c.id !== LOCAL_DRAFT_CONVERSATION_ID`).
    - Estado local `showSettled` (`false` por padrão; retorna automaticamente para `false` se `settledCount === 0`).
    - No rodapé (`WorkSidePanelFooter`), quando `settleEnabled && (settledCount > 0 || showSettled)`, exibir botão discreto `aria-pressed={showSettled}` com ícone `CircleCheck` e contador sutil, alternando entre ativas e settled.
    - Quando `showSettled === true`, exibir cabeçalho compacto no topo da lista (`Settled (N)` + botão "Voltar às ativas") listando apenas conversas settled filtradas pela busca.
    - Quando `showSettled === false`, exibir apenas ativas; se todas as conversas persistidas estiverem settled (e não houver busca nem draft ocultando o estado vazio), oferecer atalho direto para visualizar as settled.
- **[MODIFY] `src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.module.css`**
  - Estilos discretos para `.settledBanner`, `.settledToggle` (com estado `[data-active="true"]` e badge numérica compacta) e suavização de linha `[data-settled="true"]`.

### 3.2 Integração em `ChatPage` e Cache Otimista
- **[MODIFY] `src/client/lilka/features/chat/ChatPage.tsx`**
  - Calcular `const canSettleConversations = Boolean(projectScope || homeMode);` e passar `settleEnabled={canSettleConversations}` em `listProps`.
  - Tratar `action === 'settle'` e `action === 'unsettle'` em `handleSidebarConversationAction`:
    - Executar `update.mutate({ id: conversationId, settled: nextSettled })` com atualização otimista no cache (`queryConversations` para `{ projectId }` ou `{ scope: 'home' }`) e rollback em `onError`.
    - Se a conversa marcada como `settled` for a conversa atualmente aberta (`activeConversationId === conversationId`), limpar seleção (`setActiveConversationId(null)`) e abrir o rascunho local limpo (ou próxima conversa ativa, consistente com `openInLocalDraft` em Work e Home).
    - Exibir `toast.info(uiText('chat.settle.toast'), { action: { label: uiText('chat.settle.undo'), onClick: () => handleSettleConversation(conversationId, false, { reselectIfDraft: wasActive }) } })`.
    - Para `unsettle`, exibir `toast.info(uiText('chat.unsettle.toast'))`.
  - Garantir que `pickPreferredConversation` nos efeitos de auto-seleção/fallback ignore conversas `settled` (evitando selecionar uma conversa finalizada como padrão), mantendo abertura explícita permitida quando o usuário clica numa conversa settled (via toggle ou `Harness > Conversas`).

### 3.3 Badge Discreto em `Harness > Conversas`
- **[MODIFY] `src/client/lilka/features/projects/harness/sections/HarnessConversationsContent.tsx`**
  - Continuar listando todas as conversas do projeto sem filtrar e exibir um badge sutil (`uiText('chat.settle.badge')`) na linha quando `conversation.settled === true`.

---

## Critérios de Validação e Testes (DoD)

### Testes Automatizados
1. **Backend — Domínio & Portabilidade**:
   - `test/unit/server/lilka/modules/conversations/domain/use-cases/conversation-lifecycle.test.ts`: validar mutação `settled: true/false`, preservação de `updatedAt` em toggle puro de `settled`, manutenção da rejeição de `archived` legado, e auto-reabertura (`settled: false`) via `ConversationAdapter.touch`.
   - `test/unit/server/lilka/modules/conversations/home-conversations-isolation.test.ts`: validar round-trip de `settled: true` na projeção/hidratação de conversas Home em `~/.agents`.
   - `test/unit/server/lilka/modules/harness/portable-zed-history.codec.test.ts` e `test/integration/server/lilka/harness/portable-history-sharing.integration.test.ts`: validar serialização/parse YAML e projeção/importação SQLite ↔ `.agents/` para `settled`.
2. **Frontend — UI & Interações**:
   - `test/unit/client/lilka/features/projects/thread-row-menu.test.ts`: manter cenário padrão e cobrir `settle`/`unsettle` quando `canSettle: true`.
   - Novo teste DOM `test/unit/client/lilka/features/chat/chat-sidebar-settled.dom.test.tsx`: validar ocultação de conversas `settled` por padrão, ação rápida no hover, opção no menu `···`, alternância no toggle para ver/reabrir settled, e isolamento (`settleEnabled={false}` não exibe controles nem oculta).
   - Teste DOM para `Toast` com botão de ação (`action`) disparando callback e fechando o toast.
3. **Verificações de Contrato, Tipos e Lint**:
   - `rtk bun run generate:check`
   - `rtk bun run typecheck`
   - `rtk bun run lint`
   - Execução focada das suítes unitárias e de integração afetadas + `rtk bun run test:client` (ou recorte completo de chat/projects/conversations/harness).

### Verificação Manual (Smoke)
- No **Work de um projeto**: passar o mouse sobre uma conversa → clicar no ícone de settle (ou menu `···`) → confirmar sumiço imediato, aparecimento do toast com **Desfazer**, funcionamento do **Desfazer**, consulta via toggle de settled, reabertura manual e reabertura automática ao enviar nova mensagem.
- Na **Home (`lilkagent`)**: repetir o fluxo completo na sidebar à esquerda e confirmar que marcar todas como settled não exibe a tela de onboarding inicial.
- Em **Harness > Conversas**: confirmar que todas as conversas continuam visíveis, com o badge discreto `Settled` nas finalizadas.
