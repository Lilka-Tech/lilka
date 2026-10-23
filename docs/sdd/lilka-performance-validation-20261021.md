# Lilka — validação consolidada V16

Data: 21/10/2026. **Soak V16 de 60 minutos aprovado funcionalmente; correções locais adicionais em integração. Aceite integral do plano ainda não concedido.** Este relatório resume o estado atual; tentativas anteriores permanecem nas evidências. Fonte congelada `4c50c737e4be09fe02b946883b8e4f8c658b7508e06424588a854f3f4f7d6774`. Bundle gerado no workspace, sem instalar ou publicar.

## V18 — componentes aprovados; primeira tentativa física bloqueada

O CI V18 aprovou 154 arquivos e 783 testes, com zero falhas e inputs inalterados. A prova está em [CI V18](evidence/lilka-performance-implementation-20261021/implementation/desktop-ci-results-v18-r1.json), para a fonte `b1e1c82029b7e0f88a300c56f47251b39bef38d8770a45cc90eea334c4b2109e`. São testes de componentes/contratos, SDK, SQLite e fixtures nativas nos limites declarados pelo manifesto. Não representam execução das novas campanhas pela UI empacotada. O typecheck de fontes e a execução dos testes Bun são provas diferentes.

A primeira tentativa empacotada `storage-physical-full`, em `/private/tmp/lilka-quality-DLfU5H/artifacts`, falhou **antes do cenário**, com `ENOENT`: `desktop-runtime.ts` sobrescreveu `LILKA_DATABASE_PATH`, desviando o banco do caminho privado configurado pelo harness. Isso impede aceitar a lane física; não demonstra `SQLITE_FULL` e não deve ser convertido em indisponibilidade ou PASS. A correção V19 e seu reteste permanecem pendentes. O soak V16 aprovado pertence à fonte V16 preservada e não valida automaticamente V18/V19. Os 38 cenários globais continuam sem aprovação integral, assim como os gates nativos e estatísticos ainda faltantes.

## Erro do macOS enviado

O relatório identifica o PID 6926, iniciado pelo harness local, com `EXC_BREAKPOINT (SIGTRAP)`. O stderr correspondente contém `Unable to find helper app`; o kernel negou metadados de um ancestral do bundle. A política do runner foi corrigida e as execuções posteriores iniciaram UI/backend normalmente. A instalação pessoal não foi alterada. O [diagnóstico e as evidências](evidence/lilka-performance-implementation-20261021/implementation/desktop-startup-isolation-diagnostic.md) distinguem esse crash do conflito posterior de sandbox aninhado. Não há evidência de que esse crash tenha sido causado pelo consumo original.

## Resultado implementado

Os fundos usam CSS estático, sem pré-visualizações. Polling, Monaco, guests, histórico, parser e apresentação de streaming receberam limites e políticas de ciclo de vida. O backend aplica admissão de inferência, filas/bytes limitados, journal/replay paginados, quotas duráveis e encerramento explícito de owners. O plano e suas 36 tarefas continuam em [plano de implementação](lilka-performance-implementation-plan-20261021.md); o [manifesto por task](evidence/lilka-performance-implementation-20261021/implementation/implementation-status.json) separa implementação, teste local, variante empacotada e gate de plataforma.

| Contrato | Limite implementado |
|---|---|
| Inferência | 8 no desktop / 4 por time / 4 por provider; fila de 256; teste de hierarquia com capacidade 1 |
| Payload em RAM agregado | 32 MiB de contabilização conservadora; não é limite do heap |
| Diálogo | 8 MiB dentro do agregado de 32 MiB; 1.024 scopes e 1.024 perguntas; por execução, 128 perguntas / 1 MiB |
| Canal | 1 MiB local / 8 MiB global |
| Journal/replay | 4 MiB de journal / 16 MiB de replay; batches de journal de até 64 KiB e replay paginado |
| Cache live | 256 KiB / 512 eventos por execução; 4 MiB global; resync pelo journal |
| SQLite diagnóstico | 256 MiB / 1 milhão de linhas; reserva terminal de 4 KiB / 1 linha por lifecycle |
| SQLite diálogo | 64 MiB / 100 mil linhas; reserva de controle por pergunta |
| ACP | Pool de 4 / 8 diretos; stderr de 64 KiB; setup de 60 s; até 3 retries e circuit breaker |

Os limites de armazenamento são lógicos; não limitam arquivo SQLite/WAL/índices/snapshots. Reservas de payload não equivalem a RSS ou footprint. Conteúdo canônico não é apagado automaticamente para caber na quota.

## Validação executada sem providers reais

| Gate | Evidência verificada V16 |
|---|---|
| Typecheck | TypeScript 5.9.3; todos os arquivos de `src` incluídos no tsconfig; zero erros; sem novas exclusões/supressões |
| CI | 124 arquivos de teste executados pelo Bun; 671 testes; zero falhas; hashes de fonte, manifesto, testes, suporte e configuração inalterados durante a execução |
| Campanhas empacotadas | 15 aprovadas funcionalmente; todas encerraram com zero processos próprios restantes |
| Hierarquia ativa | Cancelamento e SIGKILL/restart; 4 requests estritos por variante; sem redispatch; IDs, grants e usuários preservados; pergunta e 2 receipts terminais; diálogo com 0 bytes, 0 scopes e 0 perguntas retidas |
| Journal/replay | Quota com prefixo confirmado exato; renderer desconectado e resync paginado; 6 pontos de crash com fixtures HTTP/ACP e efeito conhecido sem reexecução |
| Concorrência | Fanout de 1/16/40 workers; dois times de 40 workers cada, 80 ao todo; cancelamento enfileirado |
| Startup/dados | Datasets pequeno/representativo; reabertura; pacote corrompido e reparo; 3 layouts de índices; upgrade do original preservado para V16 no mesmo SQLite |
| Frontend/workflows | 14 fundos estáticos; editor/undo; lifecycle de guests; workflow; Router; reconnect; cancelamento/restart |
| SIGINT do executor | Teste real empacotado: saída 130, status `cancelled`, 14 processos próprios encerrados, zero restantes e sentinel externo vivo |

HTTP e ACP são fixtures determinísticas locais que atravessam SDK/adapters reais, UI, backend e SQLite em arquivo. Não usamos modelos, ACPs, contas cloud ou credenciais reais. Dados pessoais e `/Applications/Lilka.app` não foram alterados. O typecheck não inclui arquivos de teste fora do include do tsconfig; esses foram executados pelo CI.

As 15 campanhas empacotadas aprovadas têm status `quality-passed-performance-inconclusive`: a política externa Seatbelt permanece ativa, mas o sandbox Chromium interno foi desativado explicitamente apenas no runner. Nenhuma variante aprovada é promovida automaticamente a um SC global completo.

## Consumo observado

Par fresco original→V16, aproximadamente 30 s visíveis por lado, com a mesma rota e prelúdio, sem build/CI concorrente:

| Métrica | Original | V16 |
|---|---:|---:|
| CPU média; 100% = 1 núcleo lógico |56,6548% |1,4253% |
| RSS somado final; GB decimal |1,312 |1,461 |
| Footprint somado final; GB decimal |1,065 |0,753 |
| Processos com identidade estável |5 |5 |

A queda de CPU foi observada neste par diagnóstico. Sua relação com a remoção de trabalho decorativo é uma inferência; o experimento não isola a contribuição de cada alteração. Há uma única réplica por versão nesta comparação; memória apresenta medidas com direções distintas. Esses pontos não demonstram redução geral de RAM, ausência de leak, p95, GPU, energia, temperatura ou comportamento das ventoinhas. O host é compartilhado e somas de processos não são RAM física exclusiva. A [evidência bruta](evidence/lilka-performance-implementation-20261021/implementation/idle-original-vs-candidate-v16-diagnostic.json) mantém unidades, clocks, flags e limitações.

## Soak contínuo

**V16 concluído:** iniciado em 2026-10-21T18:47:59.580052Z e encerrado em 2026-10-21T19:48:10.940473Z. Foram 60 ciclos reais e checkpoints aos 10/30/60 minutos. Houve 120 turnos HTTP, 120 ACP e três times de quatro workers, sem chamadas inesperadas aos fixtures. Os estágios temporários retornaram a zero entre ciclos. Cleanup confirmou 1.418 processos próprios registrados/observados e zero restantes. Isso não equivale a três campanhas independentes de 10/30/60 minutos.

| Medida descritiva | Mediana primeiros 5 ciclos | Mediana últimos 5 ciclos |
|---|---:|---:|
| RSS somado | 1.500,84 MiB | 1.198,45 MiB |
| Footprint somado | 1.395,15 MiB | 1.806,24 MiB |
| Cache live retido | 71.408 bytes | 107.232 bytes |
| Diálogo/canais/journal/replay/transcript entre ciclos | 0 | 0 |

Por PID e identidade de início estáveis, medianas de footprint dos primeiros/últimos cinco ciclos: backend Bun 258,67→485,11 MiB; renderer 218,56→354,02 MiB; processo GPU 812,50→885,61 MiB. As medianas por papel não somam necessariamente a mediana agregada. A [atribuição por processo](evidence/lilka-performance-implementation-20261021/implementation/candidate-v16-soak60-final/soak-v16-per-role-analysis.json) usa identificação de papéis observada durante o run, sem inferir heap a partir de footprint. O crescimento de footprint requer investigação por papel/processo. RSS e footprint têm direções distintas; a série não prova leak nem sua ausência. Medições nativas precedem o teardown de editor/browser e não são simultâneas às verificações finais de rota. A [análise completa](evidence/lilka-performance-implementation-20261021/implementation/candidate-v16-soak60-final/soak-v16-final-analysis.md) preserva picos, inclinações descritivas, clocks e limitações. [Manifesto e relatório](evidence/lilka-performance-implementation-20261021/implementation/candidate-v16-soak60-final/packaged-report.json) permanecem ligados à fonte V16, preservada com o bundle antes das novas alterações.

## Defeitos encontrados e corrigidos durante a execução

O [inventário estruturado](evidence/lilka-performance-audit-20261021/issues.json) registra 45 problemas, recomendações, critérios e referências. Além dos 30 iniciais, as reproduções encontraram: cauda não confirmada em mensagem failed; duplicação após gravação canônica; discovery ask_parent/submit_result incorreto; limite arbitrário de 129 calls; perda de textDelta legado; perguntas pending órfãs; diálogo fora do teto agregado; SIGINT sem cleanup; quota convertida em inferência adicional; receipts inline órfãos; ledger de admissão só recuperado após nova inferência.

As correções preservam prefixo confirmado, identidades e resultados duráveis. Um restart de desfecho desconhecido torna o receipt terminal, mas exige reconciliação; `retryFailed` não pode repetir efeitos incertos. Boot de banco antigo aguarda a migração antes de recuperar IDs órfãos capturados; novos owners não são varridos pela fase tardia. Falhas originais e retestes estão preservados lado a lado.

## Pendências locais identificadas na revisão final

A medição V16 encerrou, sua fonte e bundle foram preservados e as correções seguintes estão em integração; ela ainda não encerra o plano. A revisão confirmou **PERF-42**: o crédito de uma página de replay é liberado antes de o tRPC serializar/enviar o DTO. Batch, HTTP lento e WebSocket podem manter cópias fora desse crédito; a magnitude exige reprodução. Os limites por estágio existem, mas o ownership do transporte ainda não está integralmente coberto. A reprodução real confirmou crédito de replay liberado com o corpo HTTP ainda retido; a correção e os testes de transporte estão em integração. Também permanecem PERF-28 (contexto hidratado integralmente), PERF-43 (ação manual ACP ausente em idle) e PERF-44 (histórico lido antes do gate de compartilhamento). São pendências locais, com código e fixtures em preparação.

Também faltam variantes empacotadas obrigatórias localmente viáveis: pressão simultânea de consumidor/writer/estágios e falha SQLite distinta de quota lógica; cancelamento isolado entre dois times e grants/CAS; resultados grandes mistos HTTP/ACP/details; reconexão intralote/epoch/ABA; matriz de reuso/TTL/falhas ACP. A [revisão de pendências](evidence/lilka-performance-implementation-20261021/implementation/local-feasible-gaps-readonly.md) desconta as variantes já aprovadas e evita tratar tudo como bloqueio externo. Não há aprovação antecipada dessas provas.

## Gates que impedem aceite integral

- Sandbox Chromium normal sob o runner, Metal/GPU, frames, energia, térmica e visibilidade nativa.
- PTY/sandbox nativo aninhado, download/capture/AX e concessão/perda de permissões reais.
- Execução nativa Linux/Windows. A contenção por Windows Job Objects ainda não foi implementada; exige criação suspensa e associação ao Job Object antes do primeiro código e validação real de handles/descendentes. O ledger POSIX não contém um fork hostil destacado antes da observação.
- Baseline estatística pareada e incerteza: 10 pares para mediana; 30 ou mais para p95; latência de streaming agrupada por execução. O par diagnóstico não substitui esses gates.
- Novas campanhas após as correções de transporte/contexto/lifecycle; o soak V16 aprovado não valida código posterior.

A [nova análise R02](evidence/lilka-performance-implementation-20261021/implementation/round2-analysis-v13.md) preserva o protocolo dos próximos workloads; a próxima rodada atualizará recursos e prioridades após a integração e as campanhas finais. A [viabilidade Windows](evidence/lilka-performance-implementation-20261021/implementation/p03-windows-job-object-feasibility.md) distingue infraestrutura existente de implementação/execução que ainda faltam.

## Evidências principais

- [Campanhas](evidence/lilka-performance-implementation-20261021/implementation/campaign-matrix-v16.json), [CI](evidence/lilka-performance-implementation-20261021/implementation/desktop-ci-results-v16.json), [typecheck](evidence/lilka-performance-implementation-20261021/implementation/typecheck-v16-result.json).
- [A06 end-to-end](evidence/lilka-performance-implementation-20261021/implementation/candidate-v16-dialogue-interruptions/dialogue-interruptions.json), [budgets e recuperação](evidence/lilka-performance-implementation-20261021/implementation/a06-global-budget-review.md), [upgrade original](evidence/lilka-performance-implementation-20261021/implementation/original-to-v16-upgrade/packaged-report.json).
- [Recibo do bundle](evidence/lilka-performance-implementation-20261021/implementation/candidate-v16-build-receipt.json), [resultados históricos](lilka-performance-implementation-results-20261021.md), [auditoria](lilka-performance-audit-20261021.md).

## Novas provas locais em integração

O teste do agregado padrão de 32 MiB passou com owners reais de transcript, canais, journal e diálogo ativos simultaneamente, sem override de budget. O teste de 1.024 perguntas duráveis também passou: cancelamento sob writer SQLite bloqueado manteve os créditos até o commit, persistiu 1.024 IDs únicos terminais e retornou a zero. São testes focados H01, ainda sujeitos à regressão final com fonte congelada. PERF-45 foi reproduzido: `Nest.close` podia concluir antes da limpeza assíncrona de uma bridge warm, mesmo com o subprocesso já encerrado; correção em implementação.

## V19 — FULL físico reproduzido; recuperação terminal pendente

PERF-47 foi corrigido no desktop V19, com 11 testes focados: o bootstrap preserva o `LILKA_DATABASE_PATH` explícito em vez de descartá-lo. A campanha passou a atingir o banco no volume privado e comprovou `SQLITE_FULL` real. Isso corrige a configuração; não aprova a recuperação da geração.

PERF-48 permanece aberto. A primeira tentativa V19 (`/private/tmp/lilka-quality-5puvoP/artifacts`) falhou em `PHYSICAL_FULL_CANONICAL_OR_PREFIX_NOT_RECOVERED`, com cleanup 14/0. A segunda (`/private/tmp/lilka-quality-gC82Z9/artifacts`) preserva diagnóstico específico: journal válido com 5 batches e 229.732 bytes, prefixo confirmado e final proibido ausente, mas zero assistants e run ainda `running` após liberar espaço. A correção de produto e novo aceite L2 estão pendentes. O harness não repara o banco nem relaxa o oráculo.

## V22 — recuperação após FULL físico aprovada funcionalmente

A campanha [physical-full V22](evidence/lilka-performance-implementation-20261021/implementation/candidate-v22-physical-full-positive/packaged-report.json) passou no app empacotado. O [oráculo persistido](evidence/lilka-performance-implementation-20261021/implementation/candidate-v22-physical-full-positive/storage-physical-full.json) confirma `SQLITE_FULL` real no volume privado, liberação de espaço, 5 batches válidos com 229.732 bytes e prefixo imutável. Um único assistant `failed` coincide integralmente com o journal, SHA-256 `04a1759ec710a90aecf5a89ae8c0920a58bbeaee7b98ac3cae4b2d17b69db97f`; o run está `error`. Houve uma requisição da fixture e cleanup de 16 processos próprios, zero restantes. A configuração PERF-47 e a recuperação terminal PERF-48 têm esta prova funcional específica; as falhas anteriores permanecem preservadas.

O typecheck V22 passou. O CI de 158 arquivos está em execução, sem resultado antecipado. As 15 campanhas originais, as outras 14 campanhas locais, upgrade, nova medição idle e soak independente de 10/30/60 minutos ainda estão pendentes para esta fonte. O soak V16 continua sendo evidência da fonte V16. A classificação V22 é `quality-passed-performance-inconclusive`: não fecha os 38 cenários globais nem os gates nativos/estatísticos.

## V22 — CI completo concluído

O [CI V22](evidence/lilka-performance-implementation-20261021/implementation/desktop-ci-results-v22-r1.json) aprovou os 158 arquivos do manifesto e 800 testes, com zero falhas e `inputAttestation` inalterado. Esta prova substitui o estado anterior de CI em execução; a aprovação da lane física permanece uma evidência empacotada separada. As demais campanhas do app, upgrade, nova medição idle e execuções independentes de 10/30/60 minutos continuam pendentes para V22. Não há aprovação global de 100% do plano ou dos 38 cenários.

## PERF-49 — graceful shutdown V22 não aceito

A revisão independente do backend confirmou que o fechamento WebSocket V22 pode produzir `server not running` e impedir `Nest.callShutdownHook`, incluindo teardown ACP/MCP. O CI V22 de 158 arquivos e 800 testes permanece aprovado no seu escopo, mas não comprova esse contrato de encerramento. O término forçado de processos também não substitui hooks cooperativos.

PERF-49 está aberto. O backend implementará singleflight e regressão com Fastify/Nest reais e sentinel dos hooks para V23. As campanhas restantes foram adiadas até a correção. A fonte V22 não deve receber aceite de graceful shutdown nem herdar a validação do futuro candidato. Nenhum app, teste ou código foi alterado por esta atualização documental.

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

## Adendo V31 — controle nativo privado e validação ainda pendente

Este adendo atualiza o escopo de validação sem apagar os estados históricos V16–V28 acima. Typecheck e build V31 foram aprovados pelo coordenador. O pipeline final de CI e campanhas V31 permanece pendente neste registro; não se presume aprovação de cenários em execução. O manifesto agora contém **182 arquivos**, sem paths ausentes ou duplicados na verificação de parsing. Isso é inventário, não resultado de CI182.

O domínio CDP `Browser.getWindowForTarget` não estava disponível na rota Electron usada pelas medições anteriores. O harness ganhou uma alternativa local: inspector **Node do Electron MAIN pertencente ao próprio run**, habilitado somente nos jobs de idle por flag explícita `nativeWindowControl`. A conexão aceita apenas loopback/porta reservada; `lsof` limitado verifica o listener no PID filho esperado. Antes de operar, o controller verifica PID, executable real, versão Electron e identidade/start do supervisor. Seleciona exatamente uma janela MAIN elegível, fixa seu ID e recusa troca de identidade. Não usa AppleScript, TCC, acessibilidade ou a instalação pessoal.

O probe privado do SDK Electron `aWcK54` comprovou a mesma janela em três estados: visível/não minimizada → minimizada/invisível → restaurada/visível, com cleanup **7 processos próprios/0 restantes**. `isFocused:false` permaneceu no relatório mesmo após a tentativa de focus; não se afirma que o SO entregou foco de primeiro plano. O probe não é a aplicação Lilka packaged nem prova equivalência de produção. Os contratos do helper e regressões do runner/restart passaram em **34 testes**; frontend idle/R02 passou em **13 testes** separados. Não foram somados como CI integral.

A fase visível exige, antes e depois da janela de observação, documento visível e janela nativa visível/não minimizada, com identidade estável. A fase minimizada exige prova nativa, mesmo quando `document.visibilityState` permanece `visible` por configuração de background throttling. Esses dois sinais aparecem separados no relatório. A restauração exige janela nativa não minimizada/visível, documento visível e settle de dois segundos antes de medir. O perfil repetido R02 foi configurado para **60 s visível +60 s minimizado +60 s restaurado**, com durações efetivamente observadas, viewport/DPR, render, counters e requests registrados. Configuração e contratos não substituem a execução desse perfil no pacote baseline e candidato. Startup p95 não é publicado com menos de30amostras; média/faixa/p50 e limitações continuam explícitas.

O marker de endpoint pronto antecede o setup do controller; este recebe marker próprio. Isso evita incluir o setup pós-endpoint no intervalo reportado de startup. A flag Node inspector ainda pode afetar o comportamento do processo: baseline e candidato devem usar a mesma configuração diagnóstica. A medição continua separada de flags normais de produção.

### Limites de plataforma e produção

- O modo local usa Seatbelt externo e, quando declarado, `outerSeatbeltOnly` com sandbox Chromium interno desabilitado. Não equivale à configuração normal de produção. O controller não relaxa a política de rede/filesystem.
- O probe de janela e os canários privados do sandbox terminal não fecham fullapp PTY, sandbox Chromium normal, permissões de captura concedidas/recusadas/revogadas ou TCC.
- GPU, energia, temperatura e ventoinhas não foram medidos por esses contratos. CPU, RSS, footprint e métricas CDP não são substitutos desses sensores.
- Windows tem implementação fail-closed de Job ownership e contratos portáveis; SDK/build, nested jobs, breakaway, parent death, descendentes e pacote Windows ainda exigem validação nativa. H01 Windows de rede/filesystem permanece implementação/integracão separada pendente.
- Linux tem launcher standalone e contratos portáveis. A branch Linux não foi compilada/executada neste host, e o supervisor H01 geral continua sem integração Linux validada. Testes nativos de kernel, display e packaged permanecem pendentes.

A revisão final deve integrar os relatórios efetivamente concluídos: CI182 com inputs inalterados; campanhas locais e matriz de variantes atuais; referências RAW2000×4096bytes com UI/export/recovery; dois boots órfãos e SIGKILL quando aplicável; upgrade original→candidato; idle com três estados; comparação R02 repetida; soaks independentes de10/30/60min e cleanup. O perfil nativo V31 de dois segundos é intrusivo e cruza terminalização/UI, portanto não concede aprovação estatística de performance. Nenhum SC global ou plano100% aprovado é declarado neste adendo.
