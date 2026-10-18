# Implementação harness — execução, eventos e contexto

Escopo autorizado: plano de pendências de 2026-10-17. Workspace atual, sem commits, sem alterações de credenciais/perfil/consentimento. Este relatório distingue implementação local de aceite no desktop instalado. Lote concluído; pendências de aceite não cobertas permanecem explícitas no quadro.

## Entregas do primeiro lote

| Task | Implementação | Validação local | Pendência de aceite |
| --- | --- | --- | --- |
| RUN-01 | Criação e importação invalidam também queryProjectById e catálogo de projetos, além da query de agentes. O backend já faz link; nenhum segundo link criado. | Inspeção do contrato e callers; validação DOM ainda necessária. | Firefox: criação/importação em dois projetos verificadas no picker sem reload e sem agência intermediária; document nonce preservado e links API corretos. |
| RUN-02 | currentSelection aceita projeto sem Git; resolução de execução vazia usa raiz autoritativa do projeto. Execução não aceita currentPath arbitrário nem seleção vazia em Git. Isolamento continua exigindo Git. | WorktreeService com diretórios/Git temporários reais: seleção vazia resolve raiz; Git rejeita seleção vazia. | Agência textual em projeto plain passou via Firefox/SQLite; falta confirmação de política Separate worktree na UI. |
| RUN-03 | Stop/Cancel exposto também no painel Work com header oculto. Cancelamento inclui filhos spawnedBy e dependsOn, deduplicados, sem tocar concluídos. | Unitário árvore com filhos duplicados/concluídos e replay idempotente. | Fixture longa linear/paralela/subagência passou com running observado; botão Cancel e persistência/reload passaram em Firefox. Corrida completion/cancel e cancelamento cloud em andamento permanecem separados. |
| RUN-04 | Evento task-updated com workspace persistido invalida catálogo do projeto correspondente. Abrir seletor também refaz consulta, cobrindo execução concluída com Work desmontado. | Helper e testes replay executados; adicionar cenário DOM completo. | Firefox: agência cria worktree Git real, evento atualiza catálogo com seletor fechado; seleção abre marcador e volta ao main sem reload. Modelo controlado; escrita de marcador pela filesystem API. |
| EVT-01 | Classificador compartilhado de falha explícita (success:false + erro/código; isError; nonzero exitCode; ok:false + errorCode). ACP real emite fase error em vez de after sem substituir payload por ACK. Domínio negativo sem erro continua retorno normal. Erro do hook de erro não dispara hook novamente. | Teste HTTP real do ACP bridge e lifecycle; payload failure/negative/success, guards de contexto e MCP stdio existentes passam. | Journal/UI/LLM/hook com Cursor real; caminho de descoberta aninhado e redaction precisam prova integrada. Não declarar contrato inteiro fechado. |
| EVT-02 | Identidade de transição estrutural independente do UUID de transporte; step.failed recuperável não terminaliza subscription/run. Snapshot completed prevalece sobre estado transitório erro. | Replay/live com UUIDs diferentes, branches e tentativas; suíte de subscription/replay. | QA Parallel/reconexão comparada ao journal. |
| EVT-03 | Writer serializa flush por run, conserva pendências em falha de gravação, correlaciona conversa/task quando runtime as fornece e fecha trace em run after/error/cancel. Não inventa conversa ou mensagem. | Terminalizações com mock repository, retry idempotente e ausência de trace fantasma. | SQL/runtime instalado stop/continue/compressão, erro de writer e timeout real. |
| EVT-04 | Inspector acessível no Context popover e painel Work; query filtra conversa/task/run dentro de projeto autorizado. Hook action failed deixa de ser confundido com provider por classificação de erro. | Integração de escopo A/B e redaction em andamento. | Configuração autorizada por link, plano efetivo e todos metadados/causa apresentados na UI requerem revisão final. |
| CTX-01 | Runtime marca execução de subagência. Contexto separa objetivo original como background, papel local e entrada recebida; informa que invocação já ocorreu. Evita injeção duplicada do objetivo no taskMissionContext. | Contrato estrutural e regressão generate-task-step passam. | Input real recebido pelo adapter mãe/filha validado em E2E determinístico. Provedor externo e traces instalados de uma única invocação/retorno permanecem separados. |
| CTX-02 | Key de ajuda falsa “ambas OFF” corrigida em EN/PT/ES pelo agente de configuração. | Integrado; typecheck passa. | Estados explícito/herdado/default no editor e builder, sem alterar defaults. |
| CTX-03 | Resposta manual passa a status no_op/completed + estratégia observada (LLM/fallback/hook) + checkpoint. UI exibe feedback e estimativas antes/depois sem alegar economia. Método interno compactNow preservado. | Regressão de compaction existente passa; testar resultado detalhado em andamento. | Feedback DOM no-op/fallback passou; configuração e compactação por UI Firefox passaram. Concorrência e matriz completa zero/um/dois turnos ainda não afirmadas. |

## Divisão para lote seguinte

AUT-01–05 e MEM-01–02 foram redistribuídos aos outros owners; os relatórios desses domínios registram sua implementação e validação. Direções de segurança:

- AUT-01: nenhuma reivindicação automática ownerNULL. Prova de titularidade precisa ser verificável; sem prova, clone/export autorizado preservando original. Acesso à pasta e login atual isolados não são prova.
- MEM-01: definição de curador nativa imutável; binding de runtime por principal autenticado, nunca alterar singleton global. Testar dois usuários com bindings diferentes e autorização. Não habilitar captura pessoal para QA.

## Comandos executados

- `bun test test/integration/server/lilka/hooks/tool-hook-lifecycle.integration.test.ts` — 11 pass, 0 fail.
- `bun test test/unit/client/lilka/features/console/views/AgenciesView/LiveProgress.helpers.test.ts test/unit/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.test.ts test/unit/client/lilka/features/task-workflow/hooks/task-live-subscription.manager.test.ts` — 25 pass, 0 fail (antes de novos casos de replay).
- `bun test test/unit/server/lilka/modules/worktrees/worktree.service.test.ts test/unit/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.test.ts` — 39 pass, 0 fail, 173 asserts; fixtures reais temporárias Git e plain removidas pelo teardown.
- `bun test test/unit/server/lilka/modules/messages/domain/services/delegated-task-context.test.ts test/unit/server/lilka/modules/messages/domain/use-cases/generate-task-step-message.use-case.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-workspace-bridge.test.ts` — 18 pass, 0 fail.
- Lote lifecycle/cancel/replay/ACP/trace de cinco arquivos — 46 pass, 0 fail, 120 asserts.
- `bun test test/unit/server/lilka/modules/messages/outbound/adapters/hook-lifecycle-trace.writer.test.ts test/unit/server/lilka/modules/messages/domain/use-cases/prepare-conversation-context.use-case.test.ts` — 16 pass, 0 fail.

Typecheck global ocorreu durante edição paralela: erros transitórios i18n e import z, corrigidos pelos owners. Resultado consolidado será registrado pela raiz após regenerar tRPC/build.

Nenhum teste unitário acima prova atualização do pacote instalado, acesso nativo, execução de modelo real ou serviços cloud. Gates de QA permanecem reais até execução integrada.

## Complemento de integração do primeiro lote

EVT-01 agora também cobre o executor nativo efetivo: `ToolSetBuilderAdapter.buildToolSet` envolve tools inline e descoberta com o mesmo classificador e `ScopedLifecycleSink`, preserva toolCallId e incrementa os contadores da geração. `toolLifecycleOwner: acp` impede wrapper duplicado no bridge. O teste atravessa o builder real e `DiscoveryToolSetBuilder`, retornando falha exit7 e comprovando fases before/error uma vez. O journal durável e o recorder legado usam a mesma classificação; um teste SQLite comprova `tool.call.failed`, identidade preservada e redaction antes da persistência para AX_TIMEOUT. Work Browser usa tanto failure nested (`success:false,error:{code,...}`) quanto bridge (`ok:false,error,code`), explicitamente reconhecidos sem interpretar um domínio negativo isolado.

RUN-03 distingue estado cancelado de etapa ignorada: `StatusKind.cancelled`, rótulo nativo traduzido, retry preservado; testes de mapeamento/card/ações 47 pass, 0 fail, 1367 asserts. Teste DOM do painel Work com header oculto comprova botão Cancel e dispatch correto: 7 pass, 0 fail, 15 asserts.

CTX-03 ganhou teste DOM no-op e fallback com estimativa que cresce (50→90), sem alegação de economia: 2 pass, 0 fail. API/compactação com matriz de estratégia e inspeção por escopo: 42 pass, 0 fail, 109 asserts.

Runtime de hooks mede duração por actionExecutionId/attempt e a persiste; duração histórica ausente é exibida como desconhecida, sem inventar 0 ms. Regressão runtime/sink/lifecycle: 46 pass, 0 fail, 96 asserts. Teste DOM do inspector: 9 pass, 0 fail.

Teste de lifecycle + journal SQLite após suportar códigos Work Browser: 20 pass, 0 fail, 70 asserts. Uma regressão de expectativa de discovery de subagents foi identificada na suite do builder e enviada ao owner CFG-04: nova política remove corretamente ferramentas sem contexto, o teste anterior ainda esperava que fossem anunciadas. Não esconder esse resultado como verde integrado.

## Encaminhamento de QA integrado

Revisão independente dos patches desktop da raiz identificou race de enumeração de fontes na gravação (focus/retry fora de ordem e callback canStart stale). A raiz corrigiu e adicionou teste de resposta fora de ordem. Nenhum bypass de escopo ou perda de scratch foi confirmado na revisão de Save As/createOnly/permissões/AX.

O smoke `test/scripts/portable-packaged-electron-smoke.mjs` foi atualizado ao contrato atual: Settings oferece Synchronize `.agents`; controles de migração legada não existem. O contrato v0 rejeita preview/execute de migração legada; o smoke exige essa rejeição explícita, testa o toggle `.agents` desligar/recarregar/religar e preserva bytes da origem e do arquivo externo. O resultado declara a camada API e não inventa validação de botão UI removido. `node --check` passou; execução empacotada é da raiz.

Apoio CLD-02 produziu execução real de API/Redis/PostgreSQL/worker com modelo determinístico substituído apenas na fixture. Resultado e limites em [cloud-local-worker-validation.md](cloud-local-worker-validation.md). A camada desktop/UI continua independente.

### Regressão integrada final do lote

Comando `bun test` com os 17 arquivos de runtime/tool builder/ACP/trace/checkpoints/step message/cancel/executor/replay/journal/hooks listados no log privado `/tmp/harness-integrated-tests-final.log`: **211 pass, 0 fail, 626 asserts, 17 arquivos**. A primeira rodada revelou dois mocks de cancelamento sem o método já existente `findBySpawnedByTaskId`; fixtures foram corrigidas e o lote inteiro repetido, sem omitir os testes. `bunx tsc --noEmit --pretty false` terminou com código0 na árvore integrada. Esse PASS local não substitui os gates de UI/runtime instalado anotados por task.


## QA Firefox de agência e correção de escopo inicial

API E2E fortalecida: 13 passed (8.7s), cobrindo linear, paralela, subagência, contexto efetivamente recebido pelo modelo e cancelamento somente após observar passos running. Paralela e subagência não mantêm registros running nem executam continuações após cancelar.

Firefox headless: `cancellation-ui.e2e.test.ts` e `context-control-ui.e2e.test.ts`: 2 passed (28.3s). O primeiro cria task por UI em pasta sem Git, observa execução, cancela pelo botão, verifica SQLite independentemente e recarrega com Cancelled. O segundo configura hooks e estratégia por UI e verifica persistência após reload.

A UI revelou race real no primeiro envio: readiness incluía projectId, mas generation iniciava antes do efeito popular a referência. `useConversationStream` agora recebe escopo da superfície e atualiza a referência sincronamente; o servidor também deriva e valida o projeto persistido (agente CFG). TypeScript passou após as duas correções. Seed de modelo E2E foi corrigido para relation provider real, sem afrouxar guards de produção. Log: `/tmp/harness-e2e-scope-fixed-ui.log`.


### Concorrência real de hooks e agência paralela

A jornada Firefox identificou falha real após subagência, antes de invocar os modelos dos workers paralelos: task `HOOK_ACTION_FAILED`, journal com `Diagnostic authorization requires a transaction`. A reprodução isolada reutilizou apenas o SQLite sintético autorado por essa jornada e os scripts QA. O erro foi reproduzido em dois segundos; os scripts em si e a matriz paralela simplificada passavam.

`ProjectHookDefaultsService.ensureForLilkagent` iniciava `dataSource.transaction` fora do coordenador comum enquanto os journals abriam transações diagnósticas. A correção usa `runSerializedTransaction`, preservando autorização transacional. O mesmo grafo concluiu após a única alteração, em 1612 ms e 2888 ms em duas execuções, com os dois workers e consolidação concluídos. [Evidência sanitizada](harness-parallel-hook-transaction-evidence.json).

Regressão SQLite real: oito transações diagnósticas concorrentes com oito aplicações de defaults, manager ativo durante o write, defaults únicos e conexão encerrada. `bun test test/integration/server/lilka/hooks/scoped-lifecycle-sink.integration.test.ts`: 15 pass, 0 fail, 61 asserts. `bunx tsc --noEmit --pretty false`: código 0 após o fix. O reteste Firefox completo passou separadamente, conforme resultado abaixo; o replay é uma camada independente.


### Aceite Firefox final após a correção causal

`bunx playwright test --config /tmp/lilka-harness-firefox.config.ts workshop-ui.e2e.test.ts --reporter=line`: **3 passed (3.4m), 0 fail**. Firefox headless instalado; apenas transporte de modelo controlado pela fixture.

- Autoria real por UI de agência, subagência, steps paralelos, conexões, dez eventos de script e regras de compressão; edição e reload confirmam persistência. Execução por UI chega completed, nove registros de execução concluídos; os workers se sobrepõem temporalmente e a consolidação recebe ambos outputs. Histórico exibe resultado e permanece após reload. [Reread SQLite sanitizado](agency-ui-workflow-evidence.json); screenshot `output/playwright/agency-regression/workshop-ui.e2e-UI-creates-e93a9-lel-agents-and-scoped-Hooks/completed-history.png`.
- Hook de script falha deliberadamente; edição pela UI é persistida e a próxima conversa executa o script reparado, com resposta preservada após reload.
- Regressão reduzida atravessa chat antecedente, etapa linear, subagência, paralelo e todos os hooks persistidos, sem falha diagnóstica de transação.

Rodadas anteriores expuseram falhas dos helpers de QA: timeout de autoria180s durante build concorrente e locator global ambíguo quando mais de uma regra de usuário existe. O teste longo recebeu prazo300s e o helper agora edita a ação pelo ID retornado por createHook; todos os asserts de produto foram preservados. O resultado final acima substitui os logs intermediários `fixed-final` e `workshop-full-diagnostic`, sem ocultar sua causa.

Regressão adicional de defaults/contexto/coordenador: 18 pass, 0 fail, 49 asserts em três arquivos (`deterministic-main-chat-context`, `legacy-hook-state-migration`, `sqlite-write-coordinator`). TypeScript final: código0. Nenhum commit foi criado e nenhum segredo/perfil pessoal foi alterado. Cloud API/worker sintéticos permanecem sob ownership da raiz para smoke final/cleanup.


## Fechamento RUN-01 e RUN-04 por UI

Firefox headless final: **2 passed (12.4s), 0 fail**, log `/tmp/harness-e2e-run01-run04-final-boundary.log`.

RUN-01: dois projetos isolados. O teste prima o cache no Work, cria agente pelo Workshop e retorna ao picker por navegação SPA; depois importa uma cópia pelo Workshop do segundo projeto. O picker apresenta e seleciona os IDs corretos, a API confirma linkedAgentIds distintos e linkedAgencyIds vazio. Um nonce em window comprova que o documento não recarregou durante cada jornada. Fixtures de provider/model foram preparadas previamente; nenhuma agência intermediária foi necessária nos projetos.

RUN-04: Git sintético com commit local de fixture e agency criada no servidor QA. A task inicia pelo formulário UI com Separate worktree ativo. O teste observa a conclusão e o novo path no catálogo atualizado por evento enquanto o seletor continua fechado; depois escolhe a branch, abre marcador com bytes exclusivos e retorna ao main, cujo README contém bytes diferentes do checkout isolado. O nonce do documento permanece. [Evidência](run04-worktree-ui-evidence.json); screenshots em `output/playwright/agency-regression` (`returned-main-workspace.png`, `imported-agent-picker.png`). O modelo é controlado, e os bytes do marcador/README isolado são preparados pela filesystem API real, sem alegar que o modelo executou uma tool de escrita.

A jornada revelou um bug real adicional: WorkspaceFilesProviders ignorava selection e mantinha o explorador na pasta main apesar do seletor mostrar a branch. Agora Files/terminal usam apenas o checkout selecionado que existe no catálogo do servidor; seleção forjada retorna à pasta configurada. Main e containers de múltiplos repositórios mantêm sua semântica. Na troca, ProjectContext não publica checkout antigo com boundary novo e conserva a boundary configurada mesmo durante validação/error. Só CodeExplorer remonta por raiz; EditorProvider e drafts não são descartados. Pedidos de paths antigos continuam sujeitos à boundary atual.

Também foi corrigido o warning React padding/paddingLeft no seletor, substituindo shorthand por quatro valores equivalentes. O E2E exige ausência desse warning. Testes locais: seleção/catalog boundary 3 pass/5 asserts; ProjectContext/source contratos 4 pass/16 asserts; DOM transição, resposta fora de ordem e raiz inválida 1 pass/10 asserts. TypeScript passou. Manifest regenerado: 1481 arquivos, 1370 batches.

As rodadas intermediárias identificaram erros nos novos helpers: regex de branch antiga, campos agents/agencies em vez de linkedAgentIds/linkedAgencyIds, espera por label main em vez de Main workspace e assert sobre Monaco oculto quando README abre como Markdown. Foram corrigidos para o contrato atual; o resultado final valida conteúdo visível, estado confirmado da seleção e preservação do documento, sem reduzir critérios de aceite.
