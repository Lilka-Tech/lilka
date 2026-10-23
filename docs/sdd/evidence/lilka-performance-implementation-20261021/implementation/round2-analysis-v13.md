# R02 — análise e gates após V13

Esta nota sucede [round2-analysis-v12.md](round2-analysis-v12.md), preservada. Snapshot documental em **2026-10-21T17:42:11.950927+00:00**; o soak60 retake está em execução. A nota separa qualidade local observada, medição diagnóstica e aceite ainda pendente. Não declara todos os SC01–SC38 aprovados ou conclusão integral do plano.

## Qualidade local verificada

O typecheck global V13 passou, sem novas exclusões/suppressions, para o fingerprint `551c923f35bbcd17092552a57ed70d21a6b3dd76e43b93e8881e3ea865c41c54`. O CI local executou **116 arquivos / 627 testes / zero falhas**, com `inputAttestation.status=unchanged`. Fontes nesta pasta: `typecheck-v13-result.json`, `desktop-ci-results-v13.json` e seus logs. Testes fora do include do tsconfig foram executados pelo Bun CI; isso não os torna parte do typecheck global.

Três campanhas packaged V13 têm resultado real `quality-passed-performance-inconclusive` e cleanup `exit-confirmed`, com zero processos owned restantes:

| Campanha | Evidência e escopo executado |
|---|---|
| Crash literal, seis fronteiras | `candidate-v13-crash-matrix/crash-matrix.json`: seis casos e seis restarts concluídos; origem `/private/tmp/lilka-quality-o2U2Er/artifacts`. Casos HTTP 1/2/6 e ACP stdio com efeito argv 3/4/5. |
| Expanded | `candidate-v13-expanded/packaged-report.json`: HTTP/ACP, tools/team, editor/background/browser, reconnect e cancel-restart; origem `/private/tmp/lilka-quality-CJIv8E/artifacts`. |
| Original preservado → V13 | `original-to-v13-upgrade/packaged-report.json`: banco completo criado pelo bundle original, quatro turnos duráveis e migrations/reabertura pelo candidato no mesmo SQLite privado; origem `/private/tmp/lilka-quality-weBWPf/artifacts`. Não é uma projeção de poucas entidades, nem valida versões históricas diferentes da referência executada. |

A falha local de prefixo canônico após quota foi corrigida antes desta revisão: failed/cancelled reconcilia somente os batches confirmados após o writer em voo encerrar; o save canônico fixa a identidade antes de diagnósticos posteriores. A recuperação de orphan também recebeu correções reproduzidas para 129 calls pequenas e narrativa legada `textDelta`, usando predecessor SQL, normalização existente e crédito de página liberado em exceções. O CI V13 inclui as regressões correspondentes. Esses resultados não prometem durabilidade de tail provisório nunca commitado.

A quota diagnóstica padrão continua **256 MiB / 1 milhão de linhas lógicas**, com reserva terminal. Esse accounting não limita o tamanho físico de SQLite, WAL, índices, backups ou snapshots. Mensagens/checkpoints funcionais têm contratos próprios; contadores de bytes conservadores também não equivalem ao heap físico medido.

## Soak ainda pendente

O primeiro soak60 falhou no locator de editor/rota antes de completar ciclos. A evidência foi preservada em `candidate-v13-soak60-route-failed/`; cleanup confirmou zero owned restantes. Não foi um soak de 60 minutos bem-sucedido nem evidência de estabilidade sustentada.

O retake foi iniciado em `2026-10-21T17:39:40.677837+00:00`, com duração planejada de 60 minutos e checkpoints de **10, 30 e 60 minutos**, conforme `/tmp/lilka-performance-implementation-20261021/soak-v13-retake-launch.json`. Nesta emissão seu estado é `running`; resultado final, ciclos e checkpoints efetivos precisam ser lidos nos artefatos ao terminar. Não contar intenção de executar ou um checkpoint intermediário como PASS do soak. Nenhum app, build ou teste adicional foi iniciado para produzir esta nota durante a medição.

## Idle fresco: sinal observado, não estatística de produção

O artefato `idle-original-vs-candidate-v13-diagnostic.json` registra um par novo original → V13, com o mesmo prelúdio HTTP2/ACP2, rota Projects e seleção legada `rb-aurora`:

| Observação visível | Original | Candidato V13 |
|---|---:|---:|
| Janela observada | 30.045,96 ms | 30.047,83 ms |
| CPU média, 100% = um núcleo lógico | **59,8973077583%** | **1,5405114947%** |
| Processos de identidade estável pareados | 5 | 5 |
| Canvas decorativo | 1 | 0 |
| Cleanup owned restantes | 0 | 0 |

O contador é delta de CPU acumulada das identidades observadas; o artefato o rotula como limite inferior. A redução é consistente com menos trabalho decorativo em idle. Há **uma réplica de aproximadamente 30 segundos por lado**, host compartilhado e configuração diagnóstica `outerSeatbeltOnly`. Não houve build/test concorrente nesse par, segundo o manifesto. Não mede ventoinhas, temperatura, energia ou GPU; não é p95 nem garantia de redução equivalente em produção.

A janela oculta permanece `unavailable`: CDP não oferece `Browser.getWindowForTarget` nesse runner. Sampling pode perder processos curtos e picos intermediários. RSS/physical footprint somados não são RAM física exclusiva; GC e caches impedem interpretar um ponto final como prova de leak ou de sua ausência. O sandbox interno normal Chromium estava desligado sob a política H01 externa: `productionFlagsEquivalent=false` e `productionPerformanceAcceptance=false` estão explícitos no artefato.

## Gates que permanecem abertos

- **Sandbox interno normal Chromium, GPU e energia/térmica:** requerem runner e hardware compatíveis; a execução funcional atual não fecha equivalência de produção.
- **PTY e sandbox nativo aninhado:** a lane ACP argv de SC21 preserva efeitos/ACK/journal/SIGKILL, mas não valida run_shell com PTY nativo. Os erros reais de capacidade permanecem documentados; não houve relaxamento silencioso da política global.
- **Download, capture e permissões nativas:** fixtures contratuais não substituem a execução da superfície real com concessão/perda de permissões. Auth cloud/provider real, billing e inteligência não são validados por conta local ou respostas roteirizadas.
- **Windows/Linux:** precisam das execuções correspondentes. Windows Job Objects continuam uma lacuna de implementação, não apenas um teste externo pronto. O ledger POSIX protege identidades/descendentes observados; não contém fork hostil destacado antes da observação.
- **Estatística e soak:** o par idle não fecha baseline de performance. O soak retake continua uma verificação local em execução, não um gate externo nem aprovação antecipada.

## Próxima análise R02

Manter baseline original pinada por `immutableReference`, inventários/receipt originais verificados e candidato ligado ao checkout congelado. Fixar workloads, volume, cadência das fixtures, flags, visibilidade, hardware, energia e estado dos caches. Alternar a ordem de pares e não executar build/test/campanhas concorrentes durante as janelas. Registrar ruído e critérios de amostra inválida antes da comparação; não remover outliers depois de olhar resultados.

Usar ao menos **10 repetições pareadas** para mediana de startup e somente apresentar p95 com **30 ou mais execuções** e incerteza explícita. São pisos de procedimento, não garantia de precisão de cauda; ampliar a amostra conforme a dispersão. Para streaming, coletar milhares de eventos em pelo menos **10 runs**, agrupar a análise por run e não tratar tokens correlacionados como observações independentes. p99 exige no mínimo **1.000 eventos**, além de runs suficientes para a decisão.

A conclusão deve unir causa corrigida, trabalho evitado, qualidade e métrica do mesmo workload/build. Examinar custo deslocado para clique, replay ou disco; distinguir reserva intencional, pico, patamar pós-ciclo e crescimento reproduzível. Preservar domínios de relógio: CPU acumulada para CPU, relógio monotônico compatível para latência e trace para correlação. Visibilidade DOM não é paint. Concluir o soak e confrontar checkpoints/cleanup com esse accounting antes de atribuir estabilidade sustentada ou priorizar gargalos residuais.
