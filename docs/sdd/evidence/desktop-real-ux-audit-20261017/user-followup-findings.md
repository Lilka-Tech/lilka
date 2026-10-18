# Complemento solicitado pelo usuário — 17/10/2026

## Lilka Free e ACP — configuração inicial e edição posterior

**Registro solicitado pelo usuário:** depois que o usuário concluir a configuração do Lilka Free, remover o botão de configuração inicial. O estado configurado deve oferecer uma ação de edição/manutenção, sem continuar apresentando o onboarding como pendente.

**Comportamento esperado:** permitir editar configurações existentes, incluindo trocar uma chave de API ou alterar/substituir uma conexão ACP. Essa possibilidade deve existir tanto no fluxo Lilka Free quanto no ACP configurado diretamente, fora do Lilka Free.

**Critérios de aceitação:**

- Após uma configuração concluída com sucesso, o botão de configuração inicial do Lilka Free deixa de aparecer, inclusive após recarregar ou reabrir o app.
- O usuário encontra uma ação clara para editar a configuração existente do Lilka Free e do ACP normal.
- A edição permite substituir a chave ou conexão aplicável, salvar e validar a nova configuração, com feedback de sucesso ou erro.
- Abrir ou cancelar a edição não altera as credenciais atuais. Falha na validação não descarta silenciosamente uma configuração funcional.
- Chaves existentes permanecem protegidas; a interface não exige sua exposição para permitir a substituição.

**Estado:** observação e requisito registrados a pedido do usuário; implementação e reteste ainda pendentes. Este registro não representa uma nova reprodução independente do comportamento atual.

## Arquivamento de chats e tarefas

**Observação:** o usuário relatou um controle de arquivamento solto sobre o canto superior esquerdo da janela. A implementação do `ElectronTitlebar` continha um pin `lk-work-archived-pin`, independente do conteúdo do Work. Além disso, o app ainda oferecia menus de arquivar/restaurar chats, histórico separado de tarefas arquivadas e arquivamento automático de tarefas terminais após sete dias.

**Decisão aplicada:** retirar o recurso de arquivamento de chats e tarefas. O pin, os filtros, as ações de arquivar/restaurar, a confirmação de arquivamento de tarefas e os componentes exclusivos de arquivo foram removidos. URLs antigas com `view=archived` abrem o Work normal, sem recriar o filtro. Tarefas antigas não desaparecem por idade e registros com marcas históricas de arquivo passam a integrar a listagem normal.

**Compatibilidade e preservação:** as colunas históricas `conversation.archived` e `task.archivedAt`, e os formatos de leitura/importação portável, permanecem para não destruir dados nem quebrar histórico sincronizado. Não houve migração ou alteração do banco local. As operações públicas e os casos de uso rejeitam tentativas de escrever essas marcas. As tools de conversas deixaram de oferecer `includeArchived` e retornam resultados sem a exclusão histórica; não existia tool dedicada de arquivamento a remover. Arquivamento de Knowledge Labs e recursos de terceiros permanece fora deste escopo.

**Verificação executada:** 44 testes passaram, 0 falhas e 94 asserções em seis arquivos: `conversation-lifecycle.test.ts`, `update-task.use-case.test.ts`, `thread-row-menu.test.ts`, `agency-task-history-modal-source.test.ts`, `task.dto.test.ts` e `conversation.tools.test.ts`. A busca por tools inclui explicitamente um registro legado arquivado, mantém o escopo do projeto e já não expõe `includeArchived`. `bun run typecheck` também passou. Há cobertura negativa dos contratos e dos casos de uso: nenhum write ocorre ao solicitar arquivo, restauração ou `null`. Menus de chats legados conservam as ações normais sem arquivar/restaurar. A validação visual do desktop atualizado cabe ao fluxo integrado da auditoria; esta seção não afirma um reteste visual já executado.

**Limite:** os limites de paginação existentes das listagens continuam em vigor; remover arquivo não transforma a listagem em uma exportação integral. Clientes antigos que tentarem arquivar recebem rejeição, em vez de alterar registros. Credenciais e dados existentes foram preservados.


## Reteste integrado no desktop instalado

Archive: controle Archived ausente no AX e visualmente no canto superior esquerdo. Histórico real da tarefaQA6e19b723... expôs Delete task e Close task history, sem Archive/Restore. Menus de chats sem arquivamento têm cobertura focada de testes; nenhuma operação de exclusão foi executada. Dados legados preservados sem migração destrutiva.

Apple: Console → Providers → pesquisa apple retornou No results. Console → Models → pesquisa apple também retornou No results. Pesquisas limpas ao terminar. Nome do menu nativo observado como Lilka. Bundle continua /Applications/Lilka.app, extensão normal de pacote macOS; appId, dados e credenciais preservados.

Instalação local por troca controlada após quit, com backup e verificação SHA-256 de app.asar/runtime; registros em output/desktop-real-ux-audit-20261017/user-followup-update/update.json.

Regressão conjunta executada antes do adiamento de Office: **220 pass, 0 fail, 2060 assertions, 29 arquivos**. Comando exato e log em output/.../followup-test-command.txt e followup-regression.log. Typecheck e diff-check passaram; runtime e renderer compilaram; manifesto regenerado (1445 arquivos). Isto não representa aprovação completa do Office nativo.

## Direção de produto posterior

Office nativo ficou de lado por solicitação do usuário. Futuro acesso deve ocorrer pelo navegador e ferramentas de serviços, como Drive e Microsoft 365 Online. A migração não foi implementada nesta rodada. Correções de preservação de fórmulas/mesclas já concluídas e instaladas antes do adiamento permanecem; o patch ainda não validado para foco da segunda aba foi retirado. Nenhum teste Office novo foi iniciado após essa orientação; permissões Office temporárias do agenteQA foram desligadas.
