# Épico 04 — Página Cowork (performance + chat lateral)

## 04.1 Performance ao abrir pastas e arquivos

### Diagnóstico (causas ranqueadas)

1. Cascata do watcher (mais provável): watch recursivo na raiz com `changedPaths` vazio faz, a cada
   evento de FS: `refreshTree` recursivo em TODAS as pastas expandidas + git status + re-leitura de
   TODOS os arquivos abertos.
   - `CodePage.tsx:267-282` (subscribe recursivo, `onData` manda `changedPaths: []`).
   - `CodeExplorer.tsx:412-426` (refresh da árvore + git status por token).
   - `useFileTree.ts:159-198` (`refreshExpandedNodes` recursivo).
   - `CodeEditorArea.tsx:137-160` (relê todos os abertos quando `changedPaths` vazio).
   - `node-fs-sync-watch.adapter.ts:55-88` (descarta o `filename`; debounce 150ms).
2. `realpathSync` síncrono bloqueando o event loop, até 3x por request no modo projeto:
   `file-validation.service.ts:31, 91, 101` (`validatePath` + `assertWithinWorkspace`).
3. `stat` sequencial por entrada + entidade completa desnecessária:
   `local-filesystem.adapter.ts:40-50`, `local-filesystem.mapper.ts:22-53`.
4. Git status caro em cada refresh (BFS de repos + até 4 git spawns por repo):
   `git-repo-discovery.helper.ts`, `git-service.adapter.ts:45-68`.
5. Sem cache no explorer (re-fetch em toda expansão; usa `trpcClient.query`, não React-Query):
   `useFileTree.ts:122-142`.
6. SHA-256 + serialização em cada `readFile` (pesa em arquivos grandes):
   `local-filesystem.mapper.ts:55-67`, `file-hash.helper.ts`.

### Tasks

- [ ] 04.1-T1 Propagar o caminho alterado no watcher: `node-fs-sync-watch.adapter.ts` já recebe
      `filename`; enviar `changedPaths` reais e, no cliente (`CodePage.tsx`), fazer refresh cirúrgico
      (só a pasta pai afetada) e reler só o arquivo aberto realmente alterado (`CodeEditorArea.tsx`).
- [ ] 04.1-T2 Tornar `validatePath` assíncrono (`fs.promises.realpath`) e cachear o realpath do
      `projectRoot`/boundary (constante na sessão) para eliminar 2 dos 3 realpath por request.
- [ ] 04.1-T3 `listDirectory` sem `stat` por item (usar `readdir(..,{withFileTypes:true})`) e DTO
      enxuto (`name`/`isDirectory`/`path`) para a árvore. `local-filesystem.adapter.ts`/mapper.
- [ ] 04.1-T4 Cache/dedupe no `useFileTree` (React-Query ou mapa por path com invalidação por caminho).
- [ ] 04.1-T5 Coalescer/aumentar debounce do git status e cachear `discoverGitRepositories`
      (evitar re-descobrir repos a cada evento).
- [ ] 04.1-T6 (opcional) Evitar SHA-256/serialização pesada em `readFile` para arquivos grandes
      (limite de tamanho / hash preguiçoso).

### Testes

- [ ] Integração `filesystem.router`: `listDirectory` retorna DTO enxuto e não faz `stat` por item.
- [ ] Bench manual: tempo de expandir pasta grande e abrir arquivo antes/depois.
- [ ] E2E `test/e2e/lilka/code/tests/{editor,git-status,search-panel}.e2e.test.ts` sem regressão.
- [ ] Teste do watcher: 1 alteração de arquivo → refresh cirúrgico (não refresh total).

### Validações

- [ ] `bunx biome check` nos arquivos tocados; regenerar tRPC se DTO de `listDirectory` mudar.
- [ ] Confirmar que a fronteira do projeto (`project.localFolderPath`) continua respeitada em
      list/read/search/write após mexer em `validatePath` (normalizar com realpath — ver skill).
- [ ] Sem vazamento de pastas irmãs no explorer.

### Revisões

- [ ] Revisar segurança de `assertWithinWorkspace` após tornar realpath assíncrono/cacheado.
- [ ] Revisar que o refresh cirúrgico não perde eventos (renome/move/delete).

## 04.2 Chat lateral do Cowork com paridade ao chat principal

### Diagnóstico

`CodeChatPanel.tsx` já reusa `ChatComposer` (`:21`, `:541-549`) e os átomos `UserMsg`/`AgentMsg`,
mas NÃO usa `MessagesList` — tem loop inline próprio (`:463-483`), indicador de streaming próprio
(`:485-538`), empty state próprio (`:456-461`), seleção via `WorkLauncherMenu` (`:428-434`) e dados
efêmeros em `useAgencyChat` (localStorage), tipo `ChatMessageWithChunks`.

Chat principal usa `MessagesList` (auto-scroll, AgencyFlowInline, chips de anexo, usage/duration,
ghost streaming) + `ChatComposer` com `fileCandidates`/AgentPicker + `useConversationStream` (DB).

### Decisão confirmada: paridade de DADOS (Opção B), com uma ressalva

- Migrar de `useAgencyChat` (efêmero, localStorage) para `useConversationStream` (persistido em DB),
  com a mesma pilha usada em `ChatPage` (retomada de run ativo, throttle por rAF, `MessagesList`).
- **Ressalva confirmada pelo usuário:** o dock do Cowork **não precisa exibir uma lista/histórico de
  conversas** (sem um `ChatSidebar`-like dentro do painel — continua sendo uma única conversa ativa
  por seleção/alvo, como hoje). PORÉM a conversa criada ali deve ser **persistida como uma conversa
  normal**, na mesma tabela/API do chat principal, e **aparecer no histórico do `ChatPage`/
  `ChatSidebar`** (não pode ser um dado isolado/exclusivo do Cowork).

### Tasks

- [ ] 04.2-T1 Migrar `CodeChatPanel` de `useAgencyChat` para `useConversationStream`
      (`surface = CODE` ou equivalente), reutilizando a mesma infraestrutura de criação/streaming/
      persistência de conversa do `ChatPage` (`ChatPage.tsx` como referência de uso do hook).
- [ ] 04.2-T2 Trocar o loop inline de mensagens (`CodeChatPanel.tsx:455-539`) por `<MessagesList>`,
      parametrizando a largura para o dock (menor que os 900px do chat principal).
- [ ] 04.2-T3 Garantir que a conversa criada a partir do Cowork seja visível/gerenciável no histórico
      principal do Chat (mesmo `conversationRouter`, mesma listagem em `ChatSidebar`) — sem exigir UI
      de histórico dentro do próprio dock do Cowork.
- [ ] 04.2-T4 Enriquecer o composer do dock com `fileCandidates` (via `useRootPromptFileCandidates`)
      e, se fizer sentido no espaço reduzido, `agents`/`AgentPicker`.
- [ ] 04.2-T5 Reconciliar o fluxo de agency do Cowork (`AgencyTaskWorkspace`/`liveTaskProgress`) com
      o modelo de conversa persistida, evitando duplicar lógica já existente em `ChatPage` para
      conversas de agência.

Arquivos: `CodeChatPanel.tsx`, `hooks/useAgencyChat.ts` (removido/substituído),
`chat/components/MessagesList/MessagesList.tsx` (+ `chat/chatLayout.ts` para largura),
`hooks/useConversationStream.ts`, `useProjectConversations` (ou equivalente de listagem).

### Testes

- [ ] Unit `CodeChatPanel.test.tsx` (já existe): atualizar para `useConversationStream` +
      `MessagesList`.
- [ ] E2E `test/e2e/lilka/code/tests/chat-panel-ui.e2e.test.ts` e `chat-agent`/`chat-agency`.
- [ ] E2E/manual: criar conversa a partir do Cowork e confirmar que ela aparece no histórico do
      `ChatPage` (mesma listagem, sem duplicação de dados).

### Validações

- [ ] `bunx biome check`.
- [ ] Paridade visual (largura/estilo do dock não deve espremer o `MessagesList`).
- [ ] Persistência da conversa do Cowork no DB e retomada de run ao reabrir (dock e chat principal).
- [ ] Confirmar que o dock do Cowork não regride para exigir uma lista de histórico (conforme
      ressalva do usuário).

### Revisões

- [ ] Revisar duplicação de lógica de agency entre `ChatPage` e `CodeChatPanel` pós-migração.

## Riscos / Decisões

- Migrar para `useConversationStream` no dock do Cowork é o maior esforço deste épico; planejar
  como um sub-passo isolado e testável antes de tocar em UI/largura.
- Mudanças em `validatePath` são sensíveis à fronteira do projeto (regra dura do produto). Testar bem.
