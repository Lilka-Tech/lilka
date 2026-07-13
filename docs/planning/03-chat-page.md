# Épico 03 — Página de Chat do projeto

Concentra a maior parte do trabalho de front. Arquivo raiz:
`src/client/lilka/features/chat/ChatPage.tsx` (subcomponentes: `ActiveChatPane`, `EmptyState`,
`MemoriesBadge`) + `components/ChatSidebar`, `components/ChatComposer`, `components/MessagesList`.

Modelagem de "kind": enum de servidor só tem `AGENT`/`AGENCY`
(`src/server/shared/enums/conversations/conversation-kind.enum.ts`). "meta" é derivado no cliente
(título placeholder "nova meta"), e metas reais são criadas por `GoalCreateForm`/`goalRouter`.

## 03.1 Sidebar: remover header interno, mover/trocar toggle, sumir por completo

- Toggle INTERNO (remover): renderizado por `WorkspaceSidebar.tsx:177-199` (botão `Menu` + título).
  O `ChatSidebar` já pode passar `hideHeader` (`ChatSidebar.tsx:235` usa `WorkspaceSidebar title="Chat"`).
- Toggle de TOPO (manter) + dropdown de projeto: `ElectronTitlebar.tsx:149-152` (dropdown antes do
  toggle) e `TitlebarToggles` `:107-120` (`chatSidebarHidden`/`toggleChatSidebarHidden`).
- "Sumir por completo" já é o comportamento do toggle de topo: `ChatPage.tsx:316-317`
  (`renderSidebar` retorna `null` quando `chatSidebarHidden`). O estado `sidebarCollapsed`
  (trilho 56px) é do toggle interno e ficará órfão para o chat.

Tasks:
- [ ] 03.1-T1 Passar `hideHeader` no `ChatSidebar` (`:235`) para sumir com título "Chat" + toggle interno.
- [ ] 03.1-T2 Inverter ordem no `ElectronTitlebar.tsx:150-151` (toggle à esquerda do dropdown).
- [ ] 03.1-T3 Confirmar que o toggle de topo esconde a sidebar 100% (já é o caso via `renderSidebar→null`).
- [ ] 03.1-T4 Limpar uso órfão de `sidebarCollapsed`/trilho 56px para o modo chat, se aplicável.

## 03.2 Histórico: remover "rascunho" + persistir texto + ícone de lápis

- Seção "Rascunho" (id virtual `__draft__`): `ChatSidebar.tsx:237-242` + `renderDraftRow` `:205-219`
  (`conversationPresentation.ts:3`).
- Conversas reais vazias viram "Sem mensagens": `ChatSidebar.tsx:126-131` +
  `isPlaceholderConversation` (`conversationPresentation.ts:8-17`).
- Agência cria conversa MESMO sem mensagem: `ChatPage.tsx:266-279` (fonte de conversas vazias).
- Texto do composer já persiste por chave `'new'` via `getDraft/setDraft` em
  `hooks/useChatShellState.tsx:192-204`; limpeza só no envio (`clearDraft('new')`).
- Ícone de lápis existe: `iconMap.ts` `Pencil` (`:172`). Botão nova conversa usa `Plus`:
  `ChatSidebar.tsx:287-298`.

Tasks:
- [ ] 03.2-T1 Remover/condicionar a seção "Rascunho" (`:237-242`) e `renderDraftRow` (`:205-219`).
- [ ] 03.2-T2 Não criar conversa de agência vazia (`ChatPage.tsx:266-279`): só criar ao ter conteúdo;
      ou filtrar placeholders da lista de histórico.
- [ ] 03.2-T3 Garantir persistência do texto digitado ao clicar em "nova conversa" (já existe via
      draft `'new'`; validar que não há `clearDraft` prematuro).
- [ ] 03.2-T4 Trocar ícone do botão nova conversa `Plus` → `Pencil` (`ChatSidebar.tsx:290`).

## 03.3 Filtros (agência/agente/meta) como dropdown ao lado da busca

- Hoje são chips segmentados no footer: `ChatSidebar.tsx:28-35` (defs), `:260-285` (UI busca+chips),
  `:167-178` (`matchesTypeFilter`), estilos `:77-101`.
- Padrão de `<select>` estilizado existe em `ChatModeSelector.tsx:31-48`.

Tasks:
- [ ] 03.3-T1 Substituir o grupo de chips por um dropdown ao lado do input de busca (flex-row),
      reaproveitando `typeFilter`/`matchesTypeFilter`.
- [ ] 03.3-T2 Remover estilos `segmentedStyle`/`segmentButtonStyle` órfãos.

## 03.4 Remover "🧠 MemPalace"

- `ChatPage.tsx:856-862` (texto na `:860`), componente `MemoriesBadge` usado só em `:608`.

Tasks:
- [ ] 03.4-T1 Remover o badge (ou só o texto) do header do `ActiveChatPane`.

## 03.5 Mover os três pontinhos (kebab) para a sidebar (hover)

- Hoje no header do chat: `ChatPage.tsx:595-616` via `ChatActionsMenu` (`ChatActionsMenu.tsx`).
- Opções: share, rename, export-json, export-md, delete (+ manage-agent): `ChatActionsMenu.tsx:5-18`.
- Handler: `ChatPage.tsx:534-579`. Menu genérico reutilizável: `components/ActionMenu/ActionMenu.tsx`.
- Itens da sidebar hoje sem menu: `ConvItem.tsx` + `renderConversationRow` (`ChatSidebar.tsx:186-203`).

Tasks:
- [ ] 03.5-T1 Adicionar `ActionMenu` (ícone `Dots`) em cada linha da sidebar, visível no hover.
- [ ] 03.5-T2 Elevar as ações por-conversa (share/rename/delete/export/manage-agent) para o nível da
      lista OU expor callbacks por conversa. ATENÇÃO: export/manage-agent hoje dependem de dados que
      só existem no `ActiveChatPane` (messages, agent) — exigem buscar por conversa.
- [ ] 03.5-T3 Remover o kebab do header do chat (ou manter conforme decisão).

## 03.6 Estado vazio → logo do Lilka + logo como ícone do app

- Texto "Envie a primeira mensagem para iniciar esta conversa.":
  `components/MessagesList/MessagesList.tsx:189` (estilo `:37-48`). Existe também `EmptyState`
  maior em `ChatPage.tsx:738` (título "Nova conversa" `:801`).
- Logo: RESOLVIDO — asset real em `assets/ffc69df1-c576-42d3-95fb-3909719c48f9.png` (espiral branca,
  fundo azul-marinho sólido, sem transparência). Ícone SVG "L" antigo em `Icon/customIcons/Logo.tsx`
  (registrado `iconMap.ts:98`) fica obsoleto para este uso.
- Ícone do app: `electron-builder.yml` NÃO define `icon` (convenção `build/icon.*`, pasta ausente);
  `electron/main.ts:74-92` (`BrowserWindow`) não passa `icon`.

Tasks:
- [ ] 03.6-T1 Substituir o texto do estado vazio pela logo (`<img src=".../logo.png">`, movendo/
      renomeando o asset para um caminho estável em `src/client/lilka/assets/` ou `public/`).
- [ ] 03.6-T2 Avaliar se precisa de uma variante "traço branco sem fundo" (recortar/extrair só a
      espiral com transparência) para não conflitar com contêineres claros da UI; se sim, gerar essa
      variante a partir do PNG existente.
- [ ] 03.6-T3 Gerar binários de ícone (`build/icon.icns/.ico/.png`, multi-resolução) a partir do
      asset existente, e configurar `mac.icon`/`win.icon`/`linux.icon` no `electron-builder.yml`;
      opcional `icon:` no `BrowserWindow` (dev/linux).

## 03.7 Composer: dropdowns de tipo + inputs por tipo

- Infra já existe no `ChatComposer.tsx:200-209` (renderiza `ChatModeSelector` se receber
  `chatMode`/`onChatModeChange`), mas NENHUMA chamada passa esses props → dropdown não aparece.
- Hoje o tipo só é escolhido no `EmptyState` (`ChatPage.tsx:800-825`); `ActiveChatPane` só tem
  `AgentPicker` ("Responder com").
- Inputs por tipo: agent = `ChatComposer` + `AgentPicker`; agency = `AgencyTaskCreateForm`
  (muitos campos: worktree, branch, PR, coluna...); meta = `GoalCreateForm` (título, executor,
  limite de loops, critérios, condições de parada).

DECISÃO CONFIRMADA: o dropdown de tipo deve alternar os formulários (opção a).

Tasks:
- [ ] 03.7-T1 Passar `chatMode`/`onChatModeChange`/`modeEntities`/`selectedModeEntityId`/
      `onModeEntityChange` ao `ChatComposer` (tanto no `EmptyState` quanto no `ActiveChatPane`) para
      exibir os dropdowns de tipo dentro/junto do composer em qualquer estado da conversa.
- [ ] 03.7-T2 Fazer o composer alternar o formulário renderizado conforme o tipo escolhido:
      `agent` → `ChatComposer` padrão (+ `AgentPicker`); `agency` → `AgencyTaskCreateForm`;
      `meta` → `GoalCreateForm`. Hoje isso só ocorre no `EmptyState` (`ChatPage.tsx:643-681,
      800-825`); estender para funcionar de forma consistente sempre que o tipo for trocado.
- [ ] 03.7-T3 Garantir que trocar o tipo no dropdown não perca o texto/estado já digitado quando
      fizer sentido (ex.: texto do agente ao alternar para agência, se aplicável).

## 03.8 Botão enviar redondo, só ícone

- Hoje: `ChatComposer.tsx:218-220` (`<Icon Send/> Enviar`). `Button` suporta `iconOnly`
  (`Button.tsx:20-34` → `.lk-icon` em `globals.css:274-278`, quadrado 44px, não redondo).

Tasks:
- [ ] 03.8-T1 Remover texto "Enviar", usar `iconOnly` + `borderRadius: 999` para redondo.

## Testes (épico)

- [ ] Unit (RTL) `ChatSidebar`: sem header interno; sem seção "Rascunho"; dropdown de filtro filtra;
      ícone de lápis no botão; kebab aparece no hover e dispara ações.
- [ ] Unit (RTL) `MessagesList`: estado vazio renderiza logo (sem o texto antigo).
- [ ] Unit (RTL) `ChatComposer`: dropdowns de tipo aparecem; botão enviar redondo/ícone; envio OK.
- [ ] E2E chat: `test/e2e/lilka/code/tests/chat-*.e2e.test.ts` e testes de chat existentes;
      ajustar seletores que dependiam de "Rascunho"/"Enviar"/"+".

## Validações

- [ ] `bunx biome check` nos arquivos tocados.
- [ ] Sidebar some 100% ao recolher; toggle à esquerda do dropdown; sem regressão de layout.
- [ ] Persistência do texto ao trocar para "nova conversa".
- [ ] Contraste/alvo de toque do botão redondo; acessibilidade do menu kebab (teclado/aria).
- [ ] Tema claro/escuro.

## Revisões

- [ ] Revisar impacto de remover conversas de agência vazias no fluxo de tasks de agência.
- [ ] Revisar ações do kebab por-conversa que exigem dados do `ActiveChatPane`.
- [ ] Revisar testes E2E que referenciam textos/ícones removidos.

## Riscos / Decisões

- 03.6: ícone do app exige gerar binários a partir do PNG existente (não é edição de texto pura);
  considerar ferramenta de conversão (ex. `sharp`/`iconutil`/`png2icons`) no momento da execução.
- 03.5: mover todas as ações para o item da sidebar pode exigir buscar messages/agent por conversa
  (custo). Confirmar quais ações são essenciais no hover.
- 03.7: alternar formulários grandes (`AgencyTaskCreateForm`/`GoalCreateForm`) dentro do composer em
  qualquer estado da conversa (não só na nova conversa) é a maior mudança de UX deste épico; validar
  com atenção o layout/scroll quando o formulário de agência (mais extenso) estiver visível.
