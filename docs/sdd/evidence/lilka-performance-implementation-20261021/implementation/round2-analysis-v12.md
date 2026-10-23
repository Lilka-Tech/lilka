# R02 — estado V12 e direção da análise seguinte

Esta nota atualiza [round2-analysis-v10.md](round2-analysis-v10.md), preservada como registro anterior. O estado abaixo é uma leitura pontual em **2026-10-21T17:22:17.410770+00:00**. A matriz e o CI ainda podem avançar após essa leitura. Esta nota não substitui o ledger de resultados mantido pelo root nem declara conclusão integral de SC01–SC38.

## Resultados observados e trabalho local pendente

O typecheck V12 passou com exit 0, sem novas exclusões ou suppressions, para `c58189235b0a118f9c23152d35da9f6291950845b4f09cdf44690ce98d7f7b52`. O receipt do candidato registra o mesmo fingerprint, app SHA-256 `b7da294f2c01dfad5557d02ed0cde2b41fbcb154da7a11e244cd33781b0759c0` e server SHA-256 `6ad163a8fd183d28450fb6eb7c4e8c9feba8c099a13e03746e4fb71ea46ccb5b`. Fontes: `typecheck-v12-result.json` e `candidate-v12-build-receipt.json` nesta pasta.

A leitura de `/tmp/lilka-performance-implementation-20261021/campaign-matrix-v12.json` encontrou:

| Campanha V12 | Estado observado |
|---|---|
| Quota diagnóstica | `quality-passed-performance-inconclusive`; exit 0; cleanup confirmou zero processos owned restantes. |
| Diálogo parent/child | `quality-passed-performance-inconclusive`; exit 0; cleanup confirmou zero processos owned restantes. |
| Workflow | `quality-passed-performance-inconclusive`; exit 0; cleanup confirmou zero processos owned restantes. |
| Router | `quality-passed-performance-inconclusive`; exit 0; cleanup confirmou zero processos owned restantes. |
| Replay limitado em RAM | `quality-passed-performance-inconclusive`; exit 0; cleanup confirmou zero processos owned restantes. |
| Matriz de crash literal | Iniciada, ainda sem resultado terminal na matriz consultada. Não registrar PASS antecipado. |
| Original preservado → candidato V12 | Reexecução V12 pendente. O caso anterior original → V10 passou; não transferir essa aprovação para V12. |
| CI dos 116 arquivos congelados | Em execução. Linhas individuais verdes não substituem resultado global nem attestation final dos inputs. |
| Soak de 60 minutos | Ainda não executado. Planejado após matriz/CI, com checkpoints de 10, 30 e 60 minutos. |

Os relatórios já copiados estão em `candidate-v12-{storage-quota,dialogue,workflow,router,bounded-replay}/`. Todos os cinco resultados acima validam qualidade nos caminhos executados; seus próprios estados mantêm performance inconclusiva.

O upgrade anterior está em `/private/tmp/lilka-quality-xrWoA8/artifacts/packaged-report.json`: primeiro boot real do bundle original preservado, quatro turnos HTTP/ACP e abertura do candidato V10 no mesmo SQLite privado; `originalUpgrade.status=passed`, sem processos owned restantes. O fingerprint candidato nesse relatório é `9f36eb7b…`, não o V12. Esse teste cobre aquele banco original real e suas migrations; não comprova suporte a outras versões históricas não representadas.

## Defeitos locais corrigidos e limites dos oráculos

O SC19 V11 expôs uma falha de correção: a mensagem failed incluía 229.499 caracteres provisórios, embora somente 114.755 estivessem confirmados em três batches. O catch usava a apresentação observada antes do commit. A correção aguarda o writer SQL em voo, descarta pending provisório e reconstrói o failed exclusivamente dos batches confirmados, com validação de digest/contiguidade e páginas cobradas nos budgets de replay/global. O aborto do attempt ocorre antes dos awaits de recuperação. A identidade canônica é marcada imediatamente após o save, impedindo uma segunda assistant se um diagnóstico posterior falhar.

A campanha V12 de quota passou com **114.755 caracteres confirmados**, três batches e `noRedispatch=true`, erro terminal explícito `internal_error` e zero processos owned após cleanup. Fonte: `candidate-v12-storage-quota/storage-quota.json`. Os testes locais adicionais cobrem prefixo vazio sem narrativa inventada, falha após save sem duplicação, commit tardio durante cancelamento, múltiplos attempts, exclusão de compaction, corrupção de digest, liberação de crédito em exceção e 129 calls pequenas. Isso corrige o defeito reproduzido; não prova ausência universal de falhas de armazenamento ou perda de dados em qualquer plataforma.

O harness SC21 também precisou de correções locais: ownership explícita para o orquestrador host, sem depender de env global, e barreira determinística para observar o PID do efeito antes de ele encerrar. A matriz atual continua sendo o gate packaged necessário. Casos 1/2/6 usam HTTP; casos 3/4/5 usam ACP stdio real com tool-call/update e script argv privado para os efeitos. Essa lane prova as fronteiras de journal, efeito, ACK e SIGKILL que executar; **não valida run_shell com PTY e sandbox nativo aninhado**. Essa capacidade continua declarada pendente em runner compatível. Não houve relaxamento da política global para fabricar esse resultado.

A quota padrão de **256 MiB / 1 milhão de linhas lógicas**, com reserva terminal, contabiliza payload e overhead definido. O cenário SC19 reduz explicitamente o teto lógico para 262.144 bytes para atingir a fronteira. Nenhum desses valores limita diretamente o arquivo SQLite, WAL, índices, backups ou snapshots do filesystem. A análise de disco deve medir essas grandezas separadamente. Os contadores de stream são accounting conservador, não medição de heap físico.

## Gates externos e lacunas que permanecem

- Configuração normal do sandbox interno Chromium, GPU, energia, temperatura e ventoinhas exigem runner/hardware compatíveis. O modo funcional macOS mantém a política externa e usa `outerSeatbeltOnly`; seus resultados não fecham equivalência dos flags de produção.
- Windows e Linux precisam de execução nativa. **Windows Job Objects continuam uma lacuna concreta de implementação**, além do gate de hardware; não classificá-los apenas como validação externa já pronta.
- O ledger POSIX verifica identidades e descendentes observados. Não contém um fork hostil que se destaque antes da observação; container/conta isolada constituem outro nível de contenção.
- Permissões nativas, captura/acessibilidade, superfícies de agentes/frame/renderização e contexto real de downloads precisam de fixtures e capacidades do runner. Um mock ou lane argv não comprova o comportamento nativo correspondente.

Crash, upgrade V12, conclusão do CI e soak não viram gates externos apenas por demandarem tempo: são verificações locais ainda pendentes nesta leitura. Uma falha reproduzível nesses caminhos exige investigação/correção local e novo build verificado, não reclassificação como sucesso parcial.

## Procedimento de medição R02

O único par de idle citado permanece **original versus V6**, anterior ao V12: 59,69% → 1,52% de um núcleo lógico em cerca de 30 segundos visíveis, com `rb-aurora`, após dois turnos HTTP e dois ACP. É um sinal diagnóstico consistente com a remoção do canvas decorativo; não mede energia, GPU ou ventoinhas, não é p95 e não comprova a distribuição V12. Fonte: `idle-original-vs-candidate-v6-diagnostic.json`.

Para a comparação seguinte, manter a referência original com `immutableReference`, pin revisado, inventários completos e receipt original; o candidato deve corresponder ao checkout congelado e receipt estrito. Fixar workload, volume, cadência das fixtures, flags, hardware, energia, visibilidade e estado quente/frio dos caches. Alternar a ordem em pares e executar sem build, typecheck ou outras campanhas concorrentes. Registrar ruído e amostras inválidas por regra prévia; não remover outliers depois de observar o resultado.

Usar pelo menos **10 repetições pareadas** para mediana de startup; só apresentar p95 com **30 ou mais execuções** e incerteza explícita. Esse piso não garante precisão da cauda: ampliar a amostra conforme dispersão e decisão. Para streaming, coletar milhares de eventos em pelo menos **10 runs**, agrupar por run e não tratar tokens correlacionados como amostras independentes; p99 requer no mínimo **1.000 eventos** e runs suficientes. Um soak de 60 minutos pode avaliar retenção e qualidade sob aquele workload, mas não substitui essas repetições nem demonstra ausência universal de leak.

Preservar os domínios de relógio: deltas de CPU acumulada para CPU, relógios monotônicos compatíveis para latência, trace para correlação. Visibilidade observada via DOM não equivale a paint. A amostragem de processos pode perder picos e processos curtos; soma de RSS/footprint não equivale a RAM física exclusiva. Exigir qualidade, mecanismo e trabalho atribuído junto com o tempo, sem deslocar custo de startup para clique/replay/disco. Cada conclusão deve apontar build, variante, tier executado, oráculo e limite correspondente.
