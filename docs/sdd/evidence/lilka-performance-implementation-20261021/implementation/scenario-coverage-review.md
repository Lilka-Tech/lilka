# Revisão factual de cobertura SC01–SC38 — atualização V8

O manifesto mantém os38 cenários sem aprovação global. Os quatro relatórios copiados de V8 registram `quality-passed-performance-inconclusive` para o fingerprint `b75a300187b38a1b11cc4a8a73bbbb41e5010e1a13029fbfbb81bfcfe934f28b`. As variantes locais recebem observações delimitadas; `fullVariantPass` e `fullScenarioPass` continuam falsos quando faltam ramos/oráculos exigidos. Fontes posteriores de A03, closed execution/quota e outras correções não herdam essa validação.

- `candidate-v8-expanded/packaged-report.json`: HTTP2/ACP2 via UI e SQLite; time com um worker; fundos estáticos/zero previews/aplicar durável; Monaco lazy, edição não salva, hide/show/undo e disco intacto; guests reais com LRU3, formulário, identidade, hash/surface/route cycles e cleanup; áudio real toca e libera proteção ao pausar; reconnect normal com prefixo único; cancelamento e restart controlado com prefixo/cursor preservados e ausência de redispatch.
- `candidate-v8-two-teams40/packaged-report.json`: dois projetos/times concorrentes com40 workers cada;84 resultados completos,82 receipts de filhos e88 requests HTTP estritos. O provider atingiu4 execuções e cada time2. A evidência comprova progresso dos dois times nesse conjunto finito; não comprova cancelamento independente nem todas as variantes de justiça/depth.
- `candidate-v8-startup-representative/packaged-report.json`: reabertura e reparo de um pacote corrompido no mesmo banco privado,1028 skills/8056 arquivos, metadados paginados e transformação aditiva de índices. Não equivale a first boot representativo, zero leituras de conteúdo medido, instrumentação SQL/I/O por fase ou inventário completo de schemas legados.
- `candidate-v8-queued-cancel/packaged-report.json`: duas submissões reais com provider cap1; B cancelada na fila antes de dispatch (`sentAt:null`); um request HTTP aceito e quiescência1242ms. Os outros pontos de corrida permanecem pendentes.

O download nativo de SC09/SC31 continua pendente. O Target identifica o guest/contexto persistente, mas a API CDP testada rejeita esse contexto antes do ACK. O resultado declara `statusScope:core-guest-lifecycle` e `requiredGates.nativeDownloadCompletion:pending`; não existe fallback para o contexto padrão nem aprovação de download. Uma lane nativa capaz de configurar a Session ainda precisa concluir o download real.

A campanha `candidate-v8-dialogue-failed` falhou antes da primeira barreira: a fixture concedia somente ferramentas de spawn, removidas pelo filtro de papel do worker, sem grant explícito de `ask_parent`. A correção da fixture mantém o assert estrito e usa a API normal para conceder a permissão. Essa correção ainda exige nova campanha; SC14/SC17 não recebem pass.

Permanecem pendentes os aceites integrados de A03 com ring/replay durável e consumidores lentos, quotas/closed execution, seis pontos de crash literal/efeito incerto, workflows/Router multi-engine, todas as variantes históricas e soak real10/30/60 minutos com contadores de ações. Drivers/testes presentes foram diferenciados de workloads efetivamente executados. O soak e a matriz de crash agora têm implementação local; a ausência de resultado longo não é descrita como ausência do driver.

Todos esses pacotes usaram sandbox externo com sandbox Chromium interno desativado. Performance de produção, frames/energia, medidas pareadas independentes, captura consentida de pixels/AX e comportamento nas demais plataformas permanecem gates próprios. Os relatórios antigos de CI falho/retakes e V2 ficam preservados como história delimitada; não foram combinados em um resultado fictício de suite completa ou aceitação atual.

## V10 campaign update (scoped evidence only)

Source fingerprint `9f36eb7b5fdd56828d9e74d4b1324e78c606e7112485763329aaf5fadb7148a7` passed the local packaged variants Router with concrete provider cap 1, bounded conversation replay, fanout 1/16/40, two teams of 40, queued cancellation, startup small/representative and expanded editor/background/guest/audio/reconnect/cancel-restart. Original preserved-bundle database → V10 upgrade also passed with the same private database (`/private/tmp/lilka-quality-xrWoA8/artifacts/packaged-report.json`). These are functional variants under outerSeatbeltOnly, not production performance acceptance.

The bounded replay campaign forced ring eviction by charged bytes, detached/rejoined the renderer while backend remained live, replayed 4 pages through the real UI, preserved the first prefix exactly once, made one provider dispatch and persisted one canonical assistant. Router used four concrete engine calls/admissions with peak HTTP concurrency 1; private candidate drafts were absent from canonical output.

SC21 six-point campaign failed after points 1 and 2 passed (accepted before content and committed prefix). Both observed runtime_restart, zero side effects and zero hidden reexecutions. Points 3–6 remain pending the fixture ACP tool lane; two passing points do not satisfy the six-point matrix. Evidence: `/private/tmp/lilka-quality-O9KSc5/artifacts/crash-matrix.json`.

V10 workflow failed its terminal-output oracle. Existing production contracts require `[concluído] WORKFLOW_FIXTURE_FINAL_RESULT`, while the oracle expected an unprefixed output. Harness golden and negative tests were corrected (4 tests / 20 assertions); packaged retest is pending. V10 dialogue failed and exposed a real ask_parent product bug; its product correction awaits V11 packaged retest. Neither is marked passed.

Exact matrix/report paths are recorded in scenario-coverage.json from campaign-matrix-v10-independent.json, campaign-matrix-v10-remaining.json and the original failed dialogue campaign-matrix-v10.json. Root will copy reports into repository evidence; current verified references retain original artifact paths. Native download completion, timed soak, remaining crash cases and other missing variants remain pending. All 38 global fullScenarioPass values remain false.

## V11/V12 completed campaign snapshot

V11 workflow originally reached a completed task but its UI oracle expected a bare text node. The corrected public DOM oracle checks the unique Output DIV of the selected task route and its exact `[concluído] WORKFLOW_FIXTURE_FINAL_RESULT` textContent. Retest `/private/tmp/lilka-quality-pAENGm/artifacts/packaged-report.json` passed. Earlier failures remain recorded.

Completed V12 campaigns for source `c58189235b0a118f9c23152d35da9f6291950845b4f09cdf44690ce98d7f7b52` passed local functional variants: logical storage quota, cap1 nested dialogue, two-step workflow, Router cap1 and bounded replay. Reports under candidate-v12-* are preferred when already copied; original artifact paths remain recorded. The V12 crash matrix finished failed after five literal restarts: cases 1–4 passed; case 5 failed SC21_TOOL_INTENT_OR_ACK_COUNTS and case 6 did not execute. Diagnosis/retest remains pending; no six-point acceptance.

SC19 quota campaign used a 256 KiB private logical diagnostic budget, retained 114755 confirmed characters in three digest-validated committed batches, persisted exactly that journal prefix in a failed canonical assistant, surfaced explicit quota terminal error in UI and made no redispatch. This is not a physical-file quota or acceptance of every disk latency/I/O failure variant.

V12 dialogue passed seven strict HTTP requests through real tools/UI with desktop/team/provider cap1, persisted one question then its answer before worker result, resumed the worker and completed three conversation results/two child receipts. V12 workflow persisted two normal routing ACKs, two model calls and the exact terminal prefix, with real UI create/Output observation. Neither constitutes all graph/branch/cancel/restart variants.

New component integration `test/harness/desktop/scenarios/agents/team-cancel-reopen-sdk.test.ts` passed 2 tests/31 assertions (`/private/tmp/lilka-quality-eRdFdk/artifacts`). Actual SDK streaming worker A is held upstream while worker B waits on real discovery ask_parent; parent abort closes A, preserves digest-confirmed prefix via real journal/persistence APIs, cancels both receipts/question, releases admission/journal leases and observes 1.5 seconds without redispatch. A second case destroys/reinitializes the actual SQLite connection and a new coordinator reads the SDK-created pending question as interrupted_restart without requeue. The test explicitly composes real seams; it is not automatic GenerateConversationUseCase/executeTeamStream handover, process restart or packaged UI cancellation acceptance.

All 38 fullScenarioPass flags remain false. Timed soak, native download and other required missing variants remain separate gates.

## V13 completed evidence and current soak boundary

V13 source `551c923f35bbcd17092552a57ed70d21a6b3dd76e43b93e8881e3ea865c41c54` passed the six literal-owned-SIGKILL crash points (`candidate-v13-crash-matrix`), expanded editor/background/guest/audio flows (`candidate-v13-expanded`) and actual preserved-original database upgrade (`original-to-v13-upgrade`). The crash proof uses HTTP boundaries and actual owned ACP fixture effects; native PTY/system-tool containment remains distinct. CI passed116files/627tests/0failures with unchanged input attestation (`desktop-ci-results-v13.json`). Earlier failed crash attempts are retained and not silently rewritten.

One fresh diagnostic idle pair observed original59.897% versus candidate1.541% CPU of one logical core over30s, end summedRSS1524908032 versus1400045568bytes, decorative canvas1 versus0, animations0 in both. This is a single outerSeatbeltOnly observation, not paired statistical or production performance acceptance. Native minimize was unavailable (`Browser.getWindowForTarget`), so hidden idle did not pass. See `idle-original-vs-candidate-v13-diagnostic.json`.

The initial60minute soak failed before completing cycle1: supplemental ACP selected another project before the main workspace editor action. That0cycle failure remains under candidate-v13-soak60-route-failed. Harness restoration now selects and waits for the exact main project/conversation after ACP and checkpoint teams; duration was not shortened. The60minute retake is currently running and receives no anticipated pass.

Expanded native download completion remains pending: the target guest browserContextId was identified, but Browser.setDownloadBehavior rejected the native Electron context before configuration acknowledgement. Core guests and real audio play/pause passed; unsupported download configuration is not completion evidence. All38 fullScenarioPass flags remain false while required variants/native gates are missing.

## V16 A06 packaged interruption acceptance (scoped variants)

`candidate-v16-dialogue-interruptions/packaged-report.json` passed for source `4c50c737e4be09fe02b946883b8e4f8c658b7508e06424588a854f3f4f7d6774`. The actual UI parent→leader→worker hierarchy reached a durable ask_parent question while the leader-answer provider streamed then held. Both lanes accepted exactly the first4strict HTTP requests; no worker resume or remaining3requests appeared during1.5s quiescence. Public API cancellation persisted question `{status:cancelled,reason:aborted}` and both receipts cancelled. Literal owned SIGKILL/restart with the same SQLite database persisted `{status:cancelled,reason:interrupted_restart}`, root runtime_restart and both receipts failed. UUID/owner/grants/provenance/identities and released admission were checked; no provider/tool redispatch occurred. Cleanup confirmed16owned processes and0remaining.

Both lanes report dialogue.usedBytes=0, liveScopes=0, liveQuestions=0 under8MiBstage/32MiBaggregate; durable dialogue storage remained available/bounded under64MiB/100krows, without claiming a physical-file quota. After cancellation,23136bytes remained in bounded conversationLive (and aggregate), representing intentionally retained finished-run reconnect history, not retained dialogue owners. After restart, both conversationLive and aggregate reported0bytes. These counters are conservative serialized-ownership charges rather than physical heap measurements.

This closes the two packaged A06 interruption variants, beyond the earlier composed SDK/SQLite seam tests. It does not approve every fanout, graph, concurrency/native failure or production performance requirement. Other V16 campaigns, the124file CI run and timed soak remain pending at this snapshot. All38 fullScenarioPass flags remain false.

## Final V16 source proof inventory

For source `4c50c737e4be09fe02b946883b8e4f8c658b7508e06424588a854f3f4f7d6774`, all15campaigns in `campaign-matrix-v16.json` completed as quality-passed-performance-inconclusive, each with0remaining owned processes: dialogue-interruptions, storage-quota, dialogue, workflow, Router, bounded replay, six-point crash matrix, fanout1/16/40, two-teams40, queued cancellation, startup-small, startup-representative and expanded UI/guests. Copied exact reports live under candidate-v16-*; oldV10–V15 failures are historical evidence rather than claims about this final proof version.

Actual preserved-original database→V16 upgrade also passed (`original-to-v16-upgrade/packaged-report.json`,21owned/0remaining). Global configured source typecheck passed (`typecheck-v16-result.json`, TypeScript5.9.3). The final component/contract suite executed all124manifest files and671tests with0failures and unchanged source/test/manifest attestation (`desktop-ci-results-v16.json` plus per-file records). Component acceptance does not substitute for missing native/fullSC variants.

Timed60minute soak remains PENDING for the final source. A new idle pair is not yet accepted here. Earlier short/failed soak records and the0cycle route-scope failure remain preserved. Native download completion, permission-dependent capture/platform fixtures, missing scenario variants and repeated statistical/production performance gates stay explicit. All38 fullScenarioPass values remain false.

## Reconciliation of obsolete coverage text (during soak, docs only)

Older missingImplementation/pendingLocalValidation strings were reconciled against exact V16 reports and CI. Basic cap1 dialogue and active-hierarchy interruption, multi-step workflow, multi-HTTP Router synthesis, current fanout1/16/40/two40, bounded UI replay and current hook regressions are no longer described as absent. Their remaining variants are still explicit: coupled consumer/writer faults, cancel-one-of-two isolation, grant/revoke/CAS ACP safe points, long mixed-engine team/results/details, forced intralot/epoch/ABA UI transport, long history and actual dual task observers, workflow branches and Router mixed/failure paths. This text correction neither creates execution evidence nor promotes a global/fullVariant acceptance. Sources/tests/harness remained frozen and no tests ran during the soak.

## V18 — componentes aprovados; primeira tentativa física bloqueada

O CI V18 aprovou 154 arquivos e 783 testes, com zero falhas e inputs inalterados. A prova está em `desktop-ci-results-v18-r1.json`, para a fonte `b1e1c82029b7e0f88a300c56f47251b39bef38d8770a45cc90eea334c4b2109e`. São testes de componentes/contratos, SDK, SQLite e fixtures nativas nos limites declarados pelo manifesto. Não representam execução das novas campanhas pela UI empacotada. O typecheck de fontes e a execução dos testes Bun são provas diferentes.

A primeira tentativa empacotada `storage-physical-full`, em `/private/tmp/lilka-quality-DLfU5H/artifacts`, falhou **antes do cenário**, com `ENOENT`: `desktop-runtime.ts` sobrescreveu `LILKA_DATABASE_PATH`, desviando o banco do caminho privado configurado pelo harness. Isso impede aceitar a lane física; não demonstra `SQLITE_FULL` e não deve ser convertido em indisponibilidade ou PASS. A correção V19 e seu reteste permanecem pendentes. O soak V16 aprovado pertence à fonte V16 preservada e não valida automaticamente V18/V19. Os 38 cenários globais continuam sem aprovação integral, assim como os gates nativos e estatísticos ainda faltantes.

## V19 — FULL físico reproduzido; recuperação terminal pendente

PERF-47 foi corrigido no desktop V19, com 11 testes focados: o bootstrap preserva o `LILKA_DATABASE_PATH` explícito em vez de descartá-lo. A campanha passou a atingir o banco no volume privado e comprovou `SQLITE_FULL` real. Isso corrige a configuração; não aprova a recuperação da geração.

PERF-48 permanece aberto. A primeira tentativa V19 (`/private/tmp/lilka-quality-5puvoP/artifacts`) falhou em `PHYSICAL_FULL_CANONICAL_OR_PREFIX_NOT_RECOVERED`, com cleanup 14/0. A segunda (`/private/tmp/lilka-quality-gC82Z9/artifacts`) preserva diagnóstico específico: journal válido com 5 batches e 229.732 bytes, prefixo confirmado e final proibido ausente, mas zero assistants e run ainda `running` após liberar espaço. A correção de produto e novo aceite L2 estão pendentes. O harness não repara o banco nem relaxa o oráculo.

## V22 — recuperação após FULL físico aprovada funcionalmente

A campanha [physical-full V22](candidate-v22-physical-full-positive/packaged-report.json) passou no app empacotado. O [oráculo persistido](candidate-v22-physical-full-positive/storage-physical-full.json) confirma `SQLITE_FULL` real no volume privado, liberação de espaço, 5 batches válidos com 229.732 bytes e prefixo imutável. Um único assistant `failed` coincide integralmente com o journal, SHA-256 `04a1759ec710a90aecf5a89ae8c0920a58bbeaee7b98ac3cae4b2d17b69db97f`; o run está `error`. Houve uma requisição da fixture e cleanup de 16 processos próprios, zero restantes. A configuração PERF-47 e a recuperação terminal PERF-48 têm esta prova funcional específica; as falhas anteriores permanecem preservadas.

O typecheck V22 passou. O CI de 158 arquivos está em execução, sem resultado antecipado. As 15 campanhas originais, as outras 14 campanhas locais, upgrade, nova medição idle e soak independente de 10/30/60 minutos ainda estão pendentes para esta fonte. O soak V16 continua sendo evidência da fonte V16. A classificação V22 é `quality-passed-performance-inconclusive`: não fecha os 38 cenários globais nem os gates nativos/estatísticos.

## V22 — CI completo concluído

O [CI V22](desktop-ci-results-v22-r1.json) aprovou os 158 arquivos do manifesto e 800 testes, com zero falhas e `inputAttestation` inalterado. Esta prova substitui o estado anterior de CI em execução; a aprovação da lane física permanece uma evidência empacotada separada. As demais campanhas do app, upgrade, nova medição idle e execuções independentes de 10/30/60 minutos continuam pendentes para V22. Não há aprovação global de 100% do plano ou dos 38 cenários.

## V24 — FULL e hooks de encerramento observados

A lane empacotada `candidate-v24-physical-full-positive` passou: 229.732 bytes em 5 batches, um assistant `failed` igual ao journal, run `error`, uma requisição e cleanup 17/0. O log backend bruto não contém os erros anteriores `server not running`/`Shutdownerror` e registra `Cronjobs stopped` e `Idle timers stopped`. Com os testes reais Fastify/Nest de singleflight, esta prova resolve PERF-49 no escopo dos hooks exercitados; não comprova todos os cleanups nativos ou plataformas.

Build e typecheck passaram para a fonte `306fe98e632e906a421426da747be8e58aee4ec006ccf234a836d68e95fe39d8`. O CI de 159 arquivos está em execução. Demais campanhas e gates permanecem pendentes para esta fonte, sem aprovação global dos 38 cenários ou ganho estatístico inferido.

## V24 — CI final aprovado; matriz local em execução

O CI final V24 aprovou 159 arquivos e 804 testes, com zero falhas e inputs inalterados. Evidência: `desktop-ci-results-v24-r1.json`. O resultado substitui o estado anterior de CI em execução. A matriz das 14 campanhas locais restantes foi iniciada e ainda não tem aceite; seus resultados serão avaliados individualmente. A prova física V24 permanece delimitada à lane já concluída. Upgrade, idle e gates temporizados também não recebem aprovação por este CI. Os 38 cenários globais continuam sem aprovação integral.

## V24 — primeira matriz local interrompida por contrato da fixture

A primeira tentativa das 14 campanhas locais restantes parou em `acp-lifecycle`, com `UNSCRIPTED_PROMPT` para o controle exato `Connection test`. Evidência preservada: `/private/tmp/lilka-quality-qr38Vk/artifacts`. O código confirma que `Load` manual explícito chama `ensureWarmSession`, executa a sonda descartável de readiness e depois aquece a sessão. A decisão é preservar esse contrato do produto e corrigir a fixture com opt-in estrito, correlação de PID e prova de saída da sonda. Não foi assumido novo defeito de produto.

A tentativa está classificada como **failed-harness-contract**, sem PASS antecipado. As 14 campanhas locais continuam pendentes; a única nova campanha local aprovada é `storage-physical-full`. O CI V24 de 159 arquivos/804 testes permanece aprovado separadamente. A correção do harness precisa de novo resultado empacotado; não modifica a fonte V24 nem fecha os 38 cenários globais.

## V25 — cancelamento independente e journal dos filhos

Build e typecheck V25 passaram. A campanha `candidate-v25-paired-cancel-positive` passou com cleanup 16/0 (`okR14e`): cancelamento de um time e progresso do outro, nos limites do oráculo. A campanha `candidate-v25-inline-child-restart-positive` passou com cleanup 24/0 (`26OctT`): dois SIGKILL reais, três chamadas sem requisição adicional, traces/calls próprios dos filhos, prefixo confirmado de 38 bytes preservado no canônico, receipts e UI coerentes, incluindo o segundo boot.

PERF-50 está corrigido com esta prova L2 delimitada; o CI final ainda está pendente. As implementações Windows Job Objects e H01 Linux estão em andamento: são tarefas de código ainda abertas, além dos testes nativos exigidos em cada SO. Não se deve descrever o restante como apenas gates externos. Os demais resultados pendentes e os 38 cenários globais não recebem aprovação integral.

## Download nativo — lane Session separada aprovada

O reteste real `FguLb2`, preservado em `native-session-download-positive`, passou com cleanup 5/0. A Session privada do Electron concluiu um arquivo de 65.536 bytes com hash esperado (`db802e…`), liberou a proteção de download na conclusão e no cancelamento, e removeu o registro somente após o evento real `destroyed`. As três tentativas negativas anteriores permanecem preservadas.

Esta lane usa Electron separado e cópia transpile-only do lifecycle do produto (hash de fonte `fa9fa610…`), com sandbox Chromium interno desativado sob o supervisor externo. Ela comprova o handler com uma Session nativa controlada; não comprova conclusão do download na Session persistente do Work Browser do bundle, nem aprova SC09/SC31 inteiros ou performance de produção.

## V26 — fonte atual e CI aprovado

Build e typecheck passaram para a fonte `72f40a4d26b68e39cc84e24972bad629ce68712e7e1420a13f6120d260517293`. O CI V26 (`desktop-ci-results-v26-r1.json`, execução `P0pzTM`) aprovou 165 arquivos e 844 testes, com zero falhas e inputs inalterados. A sequência final de 17 campanhas locais, 15 campanhas anteriores, upgrade, idle e execuções independentes de 10/30/60 minutos ainda não tem aceite antecipado. Resultados de fontes anteriores permanecem delimitados às respectivas versões.

O launcher Linux tem 5 testes/29 asserts de contrato aprovados; seu ramo Linux nunca foi compilado ou executado. H01 global Linux continua sem suporte. Windows tem 9 contratos de protocolo e 7 testes do manager aprovados; não houve compilação com Windows SDK nem execução nativa. Isolamento de rede/filesystem H01 Windows também continua sem suporte. Esses limites são distintos da implementação de ownership agora presente e impedem alegar aceite multiplataforma ou conclusão integral dos 38 cenários.

## PERF-51 — cancelamento ACP cooperativo ainda aberto

A execução estrita V26 `LrGx0H` terminou com cleanup 24/0. Retry, autenticação e resposta humana passaram nos respectivos casos. O cancelamento humano, porém, observou `human-request → human-cancel-wire-matched → SIGTERM → exit0`, sem qualquer request `session/cancel` e sem `turn-complete cancelled`. A correção anterior do oráculo de corrida não encerrou o problema: ela revelou uma lacuna real do produto, não apenas falha do harness.

O adapter enviava `session/cancel` na compaction, mas o finally normal encerrava o processo diretamente. O backend foi autorizado a implementar cursor/pending reutilizado, callback real de escrita, grace limitado a 500 ms, ACK correlacionado ao mesmo prompt e retenção da admissão até saída real. A fonte, build e CI V27 estão pendentes. O CI V26 de 165 arquivos/844 testes é antecedente; não prova essa correção. PERF-51 e os 38 cenários globais continuam sem aceite integral.

## Integração PERF-51/52 — ainda sem aceite da fonte atual

A integração atual prepara um manifesto de 170 arquivos; isso não representa CI concluído. O reader ACP limita o frame bruto a 1 MiB antes de decode/JSON, com stage observável de 16 MiB dentro do agregado de 32 MiB. Seus testes focados cobrem ownership da linha entregue, EOF natural, close real, UTF-8 fragmentado, erro de capacidade e classificação após conversão em string. O probe original exerceu o trecho exato de readline com stdout Bun real, não o app inteiro: a linha sem newline cresceu até 16 MiB; linhas curtas apresentaram backpressure e não foram classificadas como fila ilimitada.

A integração de cancelamento cooperativo inclui reserva anterior ao envio e aguardo do callback/saída reais. O retorno antecipado do consumidor com pergunta humana pendente continua em implementação/revisão. Fonte final, build, CI de 170 arquivos e campanhas/soaks dessa fonte permanecem pendentes. Provas das versões anteriores não são transferidas automaticamente.

## Fonte atual — revisão PERF-51/52 e comparação preparada

A revisão independente da correção do callback humano pendente não encontrou bloqueador restante no escopo examinado. O cancelamento é armado antes de aguardar a escrita; a regressão com adapter real retém o callback até saída real do processo, preservando admissão e crédito do reader. O conjunto focado final aprovou 87 testes: 12 de cancelamento, 67 do adapter e 8 do reader. Isso não substitui a campanha empacotada nem o CI integral da fonte atual.

O manifesto final foi ampliado para 173 arquivos. O controlador de comparação R02 tem 2 contratos aprovados/10 asserts e está congelado: cinco pares alternados, dez execuções privadas sequenciais, startup, latência observada, CPU, RSS e footprint. A comparação ainda não foi executada. Mesmo quando concluída, seus resultados serão diagnósticos locais em host compartilhado, sem inferência automática de causalidade ou performance de produção.

## V27 — política ACP estrita aprovada

A campanha `candidate-v27-local-acp-policy` passou no pacote (`TYJjwz`, cleanup 31/0). Esta prova funcional delimitada substitui a falha V26 apenas na variante correspondente. O pipeline CI173 → campanhas locais → matriz anterior → upgrade → idle → 10/30/60 permanece em execução; nenhum resultado restante ou aceite global é antecipado.

A revisão somente leitura do controlador R02 identificou que a métrica inicial de startup incluía preflight e verificação de hashes. A comparação repetida precisa separar o tempo orquestrador→ready do intervalo app-spawned→ready antes da execução. Nenhuma alteração de input foi feita durante o pipeline.

## V27 — CI final r2 aprovado

O CI final V27 r2 aprovou 173 arquivos e 951 testes, com zero falhas e `inputAttestation` inalterado (`UWX29B`). A evidência é `desktop-ci-results-v27-r2.json`. O resultado substitui o estado anterior de CI pendente; a política ACP estrita tem sua prova empacotada separada `TYJjwz`, cleanup 31/0.

O pipeline atual executa 17 campanhas locais, matriz de 16 campanhas, upgrade, idle e soaks independentes de 10/30/60 minutos. Esses resultados ainda estão pendentes e não são aprovados pelo CI. A correção da métrica R02 foi aplicada e validada em 3 contratos/17 asserts, mas a comparação repetida não foi executada. O plano completo e os 38 cenários globais permanecem sem aceite integral.

## Contrato atual PERF-54 — journal-backed transcript (V28 em validação)

O contrato canônico mantém `streamParts` como array. Mensagens pequenas/legadas mantêm partes inline; mensagens externalizadas guardam exatamente uma referência `{type:'journal-transcript-reference',version:1,executionId,throughSequence,ownerKind}`. O tipo `task` também exige `taskInputMessageId`. A referência não é um array vazio nem uma cópia redigida apresentada como original. `content`/`output` continuam preservando a narrativa integral.

Cada batch distingue `canonicalBody`/`canonicalDigest`/`canonicalByteLength` privados do `body` redigido usado na apresentação do journal. Contexto e exportação internos leem a representação canônica original, com validação de owner, digest, range e watermark. A API pública de detalhes retorna explicitamente `representation:'journal-redacted'`; a UI informa essa redação de segurança, mantém uma página por vez e não a denomina documento original bruto.

O working set externaliza payloads já confirmados no journal sem elevar o teto de 8 MiB ou o agregado de 32 MiB. Reservas antecedem cópias, índices/controles permanecem limitados e a adoção canônica transfere ownership antes de liberar temporários. Contexto, fallback e compaction que precisam da fonte completa fazem preflight antes da hidratação e antes de hooks/provider; capacidade insuficiente falha explicitamente, sem omitir ferramentas ou enviar a referência como histórico ao modelo.

A exportação de referências usa spool privado paginado em duas passagens: primeiro grava registros `message-start`/`journal-part`/`message-end` e reúne os segredos; depois emite o documento com a redação de segurança já aplicada. Cada callback de escrita termina enquanto a página ainda possui sua lease. Não há array completo de partes entre páginas. Abort e erros preservam cleanup e não viram sucesso. A materialização completa permanece somente nos consumidores de contexto que exigem essa semântica e respeitam o orçamento.

Os detalhes da UI validam conversa/task/mensagem, versão, executionId, watermark e taskInputMessageId, recusam cursor repetido ou fora de ordem e abortam ao trocar/fechar o escopo. A campanha nativa foi ampliada para exigir narrativa final visível antes dos detalhes, três páginas comparadas à API pública e zero DOM de detalhe após fechar. Essa ampliação é código de harness, não prova L2 executada. Os 7 testes focados de UI/harness passaram com 40 asserts; demais suites locais possuem relatórios próprios e não foram somadas como CI integral.

**Estado:** fonte congelada para validação V28. Build e CI V28 ainda não estão aprovados neste registro. O CI V27 de 173 arquivos/951 testes e as campanhas anteriores continuam históricos da respectiva fonte. São necessários os resultados atuais de pacote/campanhas, upgrade, idle, comparação R02 repetida e soaks independentes de 10/30/60 minutos, além dos gates nativos de plataforma.

**Contagem verificável:** o plano contém 36 tarefas. O inventário por tarefa, mantido separadamente pelo coordenador, ainda marca 6 como `partial`: H01, H05, H06, H08, R01 e R02. Isso não significa que somente essas seis possuam aceite pendente. Nenhum dos 38 cenários globais está integralmente aprovado. Ownership Windows e launcher Linux possuem código/contratos locais, mas não compilação/execução nativa equivalente nem suporte H01 global completo. Nenhum aceite nativo ou de performance de produção é inferido.
