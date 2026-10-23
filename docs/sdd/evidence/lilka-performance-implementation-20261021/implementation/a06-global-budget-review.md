# A06: orçamento global e recuperação de diálogo

Estado atual: fonte V16 congelada, typecheck aprovado, CI completo124arquivos/671testes/zero falhas com inputs unchanged. O aceite funcional empacotado de cancelamento ativo e SIGKILL/restart passou em `candidate-v16-dialogue-interruptions/dialogue-interruptions.json`:quatro requisições por lane,zero redispatch,perguntas e comprovantes terminais,diálogo0bytes/0scopes/0questions ecleanup16/0. As seções cronológicas abaixo preservam falhas e testes intermediários. O soak60 está em execução e gates nativos/estatísticos permanecem abertos; não houve modelos ou ACPs externos.

## Contratos RAM

`src/server/lilka/messages/domain/services/stream-resource-budget.ts:213` define `dialogueStreamBudget` de **8 MiB**, cobrado também dentro de `desktopStreamBudget` de **32 MiB**. Não são dois limites somáveis. Reservas de estágio e agregado falham atomicamente e devolvem crédito quando a segunda reserva não cabe.

`DialogueScopeRetention` impõe **1.024 escopos vivos** e **1.024 perguntas vivas globais**, incluindo owners suspensos que já liberaram a lease de inferência. Cada escopo reserva 512 bytes de metadados. A contabilização representa payload serializado/strings/objetos de forma conservadora; não mede heap físico.

O coordinator mantém os limites existentes por `runId`: 128 perguntas, 1 MiB de pergunta/contexto/outcomes e 1 MiB de contexto reconstruído acumulado. Os IDs têm limite UTF-8 de 256 bytes e a profundidade aceita é 0–32. `runId` pode ser o run de um líder/time, não o run da conversa raiz.

Cobranças antes de transferir ownership:

- Pergunta: UTF-8 de pergunta+contexto ×2, IDs ×2, 512 bytes de metadados e 128 bytes de controle ×2; a reserva ocorre antes do enqueue RAM.
- Contexto reconstruído: UTF-8 ×2 +32 bytes por fragmento +256 bytes por operação. É reserva conservadora das cópias usadas pelo owner, não um armazenamento do conteúdo no contador SQL.
- Outcome: o excesso serializado acima da reserva de controle de 128 bytes é cobrado antes do settlement. Oversize produz erro explícito.
- Resposta gerada: cada fragmento é cobrado antes da concatenação, com teto acumulado de 1 MiB por escopo; não depende de verificar o tamanho apenas depois de acumular a resposta inteira.
- Leitura durável: SQL agrega quantidade/tamanhos antes de carregar bodies; o resultado recebe crédito retido pelo escopo. Dados raw acima dos limites por run são recusados antes da hidratação.

`streamResourceSnapshot().dialogue` expõe `{usedBytes,peakBytes,maxBytes,liveScopes,liveQuestions}`. Os máximos são 8.388.608 bytes e 1.024 para cada contagem. Resultados históricos duráveis não são inferidos dessa medição RAM.

## Ownership, cancelamento e operações em andamento

`SubagentDialogueCoordinator` controla os owners e as operações reais de persistência/leitura/contexto. `cancelAll` marca o escopo para fechamento; a liberação exige que não haja I/O pendente nem consumidor ativo do contexto.

`beginContextUse`/`release` envolvem `generateLeaderAnswer` com `try/finally`. O crédito continua reservado após o pedido de cancelamento enquanto `startStream`/o iterador ainda usa o contexto; só o término efetivo do consumidor libera essa referência. A reserva dos fragmentos de contexto ocorre antes de construir as cópias crescentes do prompt. A string enviada ao provider permanece semanticamente igual.

`readDurableDialogue` registra a operação antes do primeiro await que pode materializar bodies. Após o SQL, verifica fechamento/shutdown antes de parsear e devolver o resultado. Uma leitura anterior bem-sucedida continua cobrada se uma segunda leitura falhar. `consumeContext` tem a mesma fence após o SQL; uma operação cancelada não autoriza construir o prompt depois que o owner fecha.

Rollback concorrente de contexto subtrai apenas a contribuição da operação que falhou; não apaga o contexto bem-sucedido de outra operação. Falhas de reserva reclamam o escopo recém-criado vazio, preservando owners anteriores. Shutdown impede novos owners; os créditos de consumidores ainda ativos não são liberados ficticiamente.

## BOOT e SQLite global

`src/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service.ts:61` usa um gate singleflight compartilhado por `DataSource` e identidade da conexão SQLite. `onModuleInit`, persistência e leituras passam pelo gate. A promessa é cacheada antes do primeiro await; a mesma conexão não varre perguntas atuais de uma segunda instância do coordinator. Reabrir a conexão, inclusive no mesmo objeto `DataSource`, executa recuperação novamente.

O BOOT atualiza atomicamente apenas `state='pending' AND outcome IS NULL` para:

```json
{"status":"cancelled","reason":"interrupted_restart"}
```

O controle cabe na reserva de 128 bytes. Não hidrata payloads, não presume correspondência com `conversation_generation_run_entity` e não faz inferência. Outcomes já terminais permanecem byte a byte. O getter retorna `outcome:null` para perguntas pendentes da execução atual; não inventa um cancelamento somente na resposta. Falha de recuperação permanece cacheada e bloqueia novas persistências.

Premissa explícita: um backend por data root. O gate de conexão não constitui fencing para dois processos externos escrevendo simultaneamente no mesmo SQLite.

`src/server/lilka/messages/domain/services/dialogue-storage-budget.ts` controla as tabelas `subagent_dialogue_record` e `subagent_dialogue_context_budget`, com **64 MiB lógicos e 100.000 rows** globais. O helper instala contabilização inicial SQL uma vez, ledger por row e triggers incrementais para INSERT/UPDATE/DELETE, incluindo UPSERT/REPLACE e rollback transacional. A coluna numérica `context_budget.bytes` é usage/referência; seu valor não é contado como conteúdo que estivesse armazenado na tabela.

O custo da row inclui IDs, payload/outcome UTF-8, overhead e `max(128,outcomeBytes)` para reservar o terminal. O índice por run limita as consultas locais. Instalação preserva dados legados já acima do teto: crescimento é recusado; redução e controle reservado continuam possíveis. Isso é uma política de freeze-growth, não uma promessa de que um banco legado já satisfazia o novo teto. A quota não mede tamanho físico do DB, WAL ou páginas livres.

Persistência usa comparação de identidade/payload/outcome no SQL e agregados por run para quantidade/bytes; não materializa todos os payloads anteriores para calcular o budget. Fixtures com 129 rows raw e uma row de 2 MiB verificam a rejeição sem SELECT de bodies históricos.

`queryGenerationResourceDiagnostics` inclui `dialogueStorage`, com `{status:'available',logicalBytes,logicalRows,maxLogicalBytes,maxLogicalRows,physicalFileQuota:false}` ou erro de disponibilidade explícito. O endpoint lê metadados de contabilização; não entrega payloads. Após settlement, o esperado RAM é zero; o histórico SQL permanece armazenado e deve respeitar a política de quota, não ser apagado para zerar métricas.

## Erros locais não recuperáveis por troca de provider

`local-resource-error.ts` percorre wrappers/cause/error de forma limitada: profundidade 8 e até 32 nós, com detecção de ciclos. Preserva o Error original quando disponível e identifica códigos/markers explícitos de quota/capacidade/integridade local. Validação comum de ferramentas e indisponibilidade normal de provider permanecem recuperáveis conforme a política existente.

Guards estão no fallback do `GenerateConversationStreamUseCase`, no fallback interno do `AiAdapter` e no Router após candidatos paralelos, antes de decisão/síntese. Um candidato com falha de recurso local impede que outro candidato bem-sucedido dispare a decisão. Uma falha normal de provider ainda permite aproveitar outro candidato.

O mapper protege `tool.execute` preservando seu receiver original. O SDK pode converter uma exceção de ferramenta em `tool-error`; a fence `stopWhen` propaga a falha local antes da próxima etapa de inferência. A ferramenta não pode esconder uma quota global e provocar outro request/modelo.

## Evidência executada

Comando base, sempre em ambiente privado H01:

```text
bun --no-env-file test/harness/desktop/runner/run-isolated-tests.mjs <arquivos explícitos>
```

- `/tmp/lilka-a06-owner-final.log`: 70 testes passaram, 311 verificações, nove arquivos, 5,67 s; artifacts `/private/tmp/lilka-quality-PdWMR9/artifacts`.
- Após a última correção de rollback da reserva inicial de `beginContextUse`, `/tmp/lilka-a06-owner-lease-freeze.log`: 14 testes passaram, 93 verificações, dois arquivos, 942 ms; artifacts `/private/tmp/lilka-quality-WCTS1X/artifacts`. Esses dois arquivos cobrem orçamento global e SDK real, inclusive a regressão nova. Não se afirma que o conjunto de nove arquivos foi repetido depois dessa última alteração.
- `/tmp/lilka-a06-global-final-v2.log`: quota SQLite real dentro do fluxo SDK confirmou um único request HTTP aceito, nenhuma inferência adicional, rollback da pergunta rejeitada, contador durável consistente e RAM liberada após fechamento do owner.
- SQL helper teve execução independente pelo desktop em `/tmp/lilka-dialogue-global-storage.log`; revisão cruzada não encontrou falha material no ledger/transações. O resultado exato do helper deve ser lido no log correspondente; não é somado aos totais acima.

Arquivos de testes necessários:

- `test/harness/desktop/scenarios/agents/dialogue-global-budget.test.ts`
- `test/harness/desktop/scenarios/agents/dialogue-boot-recovery.test.ts`
- `test/harness/desktop/scenarios/agents/local-resource-errors.test.ts`
- `test/harness/desktop/scenarios/agents/team-budget-state.test.ts`
- `test/harness/desktop/scenarios/agents/team-cancel-reopen-sdk.test.ts`
- `test/harness/desktop/scenarios/agents/discovery-sdk-dialogue.test.ts`
- `test/harness/desktop/scenarios/backend/dialogue-storage-budget.test.ts`
- `test/unit/server/lilka/modules/messages/domain/services/subagent-dialogue-coordinator.service.test.ts`
- `test/unit/server/shared/modules/ai/router-language-model.test.ts`
- `test/unit/server/lilka/modules/messages/domain/services/internal-persistence-error.test.ts`

Os testes incluem saturação multi-run, limites de escopos/perguntas, cancelamento com writer bloqueado, falha de persistência, créditos retidos durante SQL/consumidor ativos, leitura concorrente, rollback concorrente, BOOT real em arquivo SQLite, mesma conexão versus conexão reaberta, terminais imutáveis e erro de BOOT fail-closed. Fixtures SDK usam somente HTTP loopback e SQLite privado; nenhum modelo/ACP externo ou dado pessoal.

Revisão independente: desktop revisou o gate BOOT, o ownership SQL e os fences read/context; frontend revisou o `try/finally` do consumidor e o último rollback de escopo vazio. Ambos os incrementos finais tiveram signoff sem finding material pendente. O root controla build/typecheck/CI e campanhas packaged V14; seus resultados devem ser anexados separadamente, sem promovê-los a aceite nesta evidência antes de executar.

## Complemento: receipts órfãos após a campanha V14

A campanha packaged V14 encontrou uma falha adicional real em `/private/tmp/lilka-quality-KfuKm5/artifacts/dialogue-interruptions.json`: cancelamento ativo passou; após SIGKILL, o run raiz e a pergunta durável foram encerrados, mas os dois níveis de receipts continuaram `processing`. Os filhos inline não tinham linhas próprias em `conversation_generation_run_entity`. O teste não chamou `inspect` para reparar o estado nem relaxou o oráculo.

Correção congelada para V15:

- `src/server/lilka/messages/domain/services/subagent-receipt-recovery.ts`: gate por DataSource+conexão; recuperação paginada de 64 referências por vez, sem inferência. Valida USER/receipt estável, attempt generation atual separado do receiptId, parent/child, projeto/principal armazenado, igualdade das duas cópias e a identidade completa do tool-result correlacionado no source card. Principal atual da sessão não substitui a autoridade persistida.
- `SubagentDeliveryService.onModuleInit` e os métodos públicos accept/claim passam pelo gate antes de abrir suas transações. Não se inicia o gate de dentro da composição `acceptInTransaction`. Execuções conhecidas ainda ativas no mesmo processo são preservadas; a premissa de um backend por data root permanece explícita.
- A mesma transação atualiza source receipt, seu `message_subagent` tool-result e target receipt. IDs, attempts, topologia, mensagens originais e journals permanecem intactos. Fonte/target já terminais não são sobrescritos. Pares estrangeiros, inconsistentes ou malformados são preservados e contabilizados como skipped.
- Quando há assistant canônico terminal para o generationRunId atual do filho, o resultado vem desse assistant. Quando há run órfão com journal, o prefixo confirmado é recuperado antes de derivar o outcome do receipt. Não se inventa texto, completion ou journal para um filho inline sem resultado canônico.
- Um resultado interrompido por restart recebe `error:'runtime_restart'`, inclusive quando a recuperação acabou de materializar um assistant failed com prefixo confirmado. `claimOperation`, mesmo com `retryFailed:true`, devolve `reconciliation`: ausência de resultado não prova ausência de efeitos. A recuperação de um erro conhecido sem efeitos mantém o fluxo de retry anterior, coberto pelos testes existentes.

Compatibilidade e ordenação: o passe inicial consulta PRAGMA antes de depender das colunas/tabelas do journal. Se o schema necessário ainda não existe, preserva os receipts e captura somente os target IDs schema-deferred. Essa lista tem teto de 1.024 IDs e reserva de 512 KiB dentro dos budgets replay/global. Não executa migração pesada nem duplica DDL de bootstrap.

`SubagentDeliveryService.runPostListenBootstrap` está registrado em `post-listen-bootstrap.runner.ts` imediatamente após `conversationGenerationBootstrap`, que vem depois da migração do journal. A segunda fase consulta somente os IDs capturados, via parâmetro SQL `json_each`; não varre permissivamente receipts criados por novos requests. Filtra owners conhecidos ativos novamente. A lista e seu crédito são liberados após a fase real; trocar a conexão do mesmo DataSource também libera a reserva antiga antes de instalar o novo gate. Falhas transacionais permanecem fail-closed.

Evidência local executada para essa correção:

- `/tmp/lilka-a06-receipt-freeze.log`: **28 testes passaram, 225 verificações**, quatro arquivos, 8,03 s; artifacts `/private/tmp/lilka-quality-VgxPHb/artifacts`. Inclui serviço público de delivery, SDK real de diálogo/cancelamento, retry conhecido, unknown restart bloqueado para reconciliação e compatibilidade de schema.
- Após o último endurecimento para JSON malformado dos source parts, `/tmp/lilka-a06-receipt-final-focused.log`: **6 testes passaram, 41 verificações**, 532 ms; artifacts `/private/tmp/lilka-quality-iA9V65/artifacts`. Não se afirma que os quatro arquivos foram repetidos após esse último ajuste.
- Novo arquivo de CI: `test/harness/desktop/scenarios/agents/subagent-receipt-recovery.test.ts`. Usa arquivo SQLite real, dois níveis inline, terminais imutáveis, retry com generationRunId diferente do receiptId, pares cross-owner/malformados, rollback por trigger na segunda cópia, idempotência e conexão reaberta.
- A fixture de compatibilidade executa o bootstrap real de colunas/run sobre schema antigo. Cria um receipt novo entre os passes e comprova que a fase ordenada não o altera. A fixture de standalone journal comprova preservação do digest e materialização do prefixo antes do receipt terminal. Nenhuma fixture usa `inspect` como mecanismo de recuperação.
- `test/integration/server/lilka/messages/subagent-delivery.integration.test.ts` ganhou a regressão pública de unknown restart: mesmo com retry solicitado, mantém run/receipt IDs, duas mensagens e modo reconciliation. O checkpoint usado nessa unidade vem de uma aceitação real do próprio serviço; o teste documenta a restauração do snapshot durável para representar o processo anterior.

Frontend fez revisão independente final de correlação de ownership, separação receipt/attempt, atomicidade, prefixo, reconciliação, fase ordenada e liberação de crédito na reabertura. Signoff sem finding material pendente. Source/tests/harness foram congelados para V15; build, typecheck, CI e retake packaged pertencem ao root. O resultado V14 failed continua evidência histórica e não foi promovido a sucesso por testes locais.

## Complemento: inicialização antecipada do ledger de admissão (finding 41)

V15 confirmou a correção dos receipts no restart, mas o próximo oráculo estrito falhou com `A06_ADMISSION_LEASE_RETAINED`. Evidência: `/private/tmp/lilka-quality-sHnfVd/artifacts/dialogue-interruptions.json`; cleanup confirmou 18 processos owned e zero restantes.

A causa verificada era o ledger SQLite: `AdmissionJournal.prepare` reconciliava epochs antigos somente ao gravar o próximo evento de admissão. Um restart que permanecesse idle não provocava essa escrita; linhas antigas `queued/running/suspended` continuavam aparentando trabalho ativo. Esse achado não demonstra lease RAM viva: o oráculo falhou na leitura SQL antes de obter o snapshot RPC RAM. Não se deve converter metadado persistido stale em alegação de vazamento de RAM.

Correção congelada para V16:

- `src/server/lilka/messages/domain/services/admission-journal.ts` expõe `initialize()`, com promessa singleflight cacheada sincronamente pela identidade da conexão SQLite. A transação cria o schema quando necessário e altera somente epochs diferentes do processo atual em `queued/running/suspended` para `interrupted`. Estados terminais e registros do epoch atual permanecem intactos; nenhum evento de nova inferência é necessário.
- `src/server/lilka/database/initialize-lilka-data-source.ts` aguarda essa inicialização após as migrações existentes e antes de devolver o DataSource ao aplicativo. Falha de inicialização faz o initializer destruir o DataSource e propagar o erro; a aplicação não fica ready com recuperação incompleta.
- O journal distingue reabertura da mesma instância DataSource pela identidade real da conexão. Falha de boot permanece cacheada nessa conexão. Reabrir a conexão permite inicialização explícita nova. `record` inicializa antes de incrementar seu próprio contador pending, preservando os limites síncronos de fila e evitando confundir a própria chamada com I/O antigo pendente.
- `admissionJournalFor` mantém cache DataSource+conexão. Antes de substituir um wrapper antigo, verifica seu contador pending e falha com `ADMISSION_JOURNAL_REOPEN_PENDING` se ele ainda detém operação real. Isso evita criar um writer concorrente na nova conexão enquanto a operação anterior ainda está em andamento.
- Um novo DataSource ou uma conexão reaberta no mesmo processo não fabrica um restart de epoch: o processEpoch atual é preservado. Outro processo real possui outro processEpoch. A política não tenta inferir que um registro do epoch atual está órfão só porque uma conexão foi reaberta.

Validação H01 executada com arquivos explícitos e SQLite privado real:

```text
bun --no-env-file test/harness/desktop/runner/run-isolated-tests.mjs test/harness/desktop/scenarios/agents/admission-journal-boot.test.ts test/harness/desktop/scenarios/agents/team-budget-state.test.ts test/harness/desktop/scenarios/agents/router-admission-repro.test.ts test/harness/desktop/scenarios/agents/discovery-sdk-dialogue.test.ts test/harness/desktop/scenarios/agents/subagent-receipt-recovery.test.ts
```

Resultado antes do último guard da factory: **33 passaram, 200 verificações**, cinco arquivos, 1,68 s; `/tmp/lilka-admission-eager-boot-final.log`, artifacts `/private/tmp/lilka-quality-uJq9Jd/artifacts`.

Após o último guard, foi executado isoladamente:

```text
bun --no-env-file test/harness/desktop/runner/run-isolated-tests.mjs test/harness/desktop/scenarios/agents/admission-journal-boot.test.ts
```

Resultado: **5 passaram, 16 verificações**, 379 ms; `/tmp/lilka-admission-boot-factory-fence.log`, artifacts `/private/tmp/lilka-quality-VjrGbb/artifacts`. Não se afirma que os cinco arquivos foram repetidos após essa última alteração.

O novo teste cobre: arquivo SQLite com old epoch e ausência de qualquer record após restart; preservação byte a byte de current epoch/terminais em peers, novo DataSource e mesma instância reaberta; rollback integral por falha em trigger e promessa de falha cacheada; initializer real da aplicação retornando somente após reconciliar o ledger; e INSERT real do driver retido durante destroy/reinitialize, com a factory recusando nova ownership até o settlement do writer antigo.

Frontend fez revisão independente do initializer, cache por handle, filtro de epoch/estados, ordem do contador pending e guard final da factory; signoff sem finding material pendente. O root registrou `admission-journal-boot.test.ts` no manifesto (124 arquivos) e controla build/typecheck/CI/campanhas V16. Source/tests/harness permanecem congelados; o retake packaged de V16 ainda deve comprovar que o ledger está reconciliado após restart idle.
