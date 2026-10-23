# Lilka — implementação e avaliação final local V36

Execução consolidada em 22/10/2026, na branch e no workspace atuais. Implementamos e revisamos os budgets de agentes, journal, replay, cancelamento/restart e melhorias de desktop/frontend. A validação local prevista foi executada com fixtures HTTP/ACP/MCP, SQLite em arquivo e Electron empacotado, sem modelos ou ACPs externos. Não houve instalação, commit ou publicação.

As alterações de produto e as campanhas locais enumeradas foram implementadas, revisadas e verificadas, incluindo a extensão SC01/SC04/SC20. **O plano integral não está aceito:** H01 ainda não implementa uma allowlist geral de portas loopback; as variantes nativas, medições adicionais e critérios de performance continuam qualificados. **O aceite global de performance e plataformas permanece separado:** a campanha encontrou ganhos de CPU e footprint, aumentos de latência, limitações de atribuição de transporte e gates nativos não executáveis neste perfil.

## Resultado verificável

| Validação | Resultado |
|---|---|
| Typecheck global | PASS em todo `src` configurado, sem novas exclusões ou supressões |
| CI final | 202 arquivos, 1.147 testes, zero falhas; inputs antes/depois e conferência final idênticos |
| Fluxos empacotados | 22 campanhas locais + 17 campanhas da matriz; último expanded `5VSz5g` |
| Startup real | Cold representativo/grande antes do primeiro processo; relocação de dataRoot, publicação interrompida e bootstrap interrompido por SIGKILL; DB e pacotes íntegros, staging elegível zerado após recovery e segundo boot |
| Crash/cancel/restart | Seis pontos reais de SIGKILL sem redispatch; cancelamento pareado, filho inline, diálogo, replay intralote, quota e SQLITE_FULL com fixtures |
| Upgrade | Banco criado pelo bundle original real → V36, com quatro turnos e igualdade canônica |
| Soaks independentes | 10/30/60 minutos; 100 ciclos, 200 turnos HTTP, 200 prompts ACP e seis checkpoints de times; zero processos restantes nos encerramentos |
| Comparação repetida | Dez pares AB/BA, 20 execuções e 60 janelas de pelo menos 60s: visível, minimizado, restaurado |
| Proveniência | 634 verificações da base + 301 da extensão, zero erros; 65 relatórios da base e 441 arquivos; extensão com quatro campanhas finais aprovadas, quatro negativos preservados, 50 arquivos RAW e 609 arquivos de CI/logs, todos com SHA256 conferido |

O [inventário final](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/inventory.json), a [auditoria das cópias](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/audit-archived-result.json) e o [status por task](evidence/lilka-performance-implementation-20261021/implementation/implementation-status.json) permitem conferir cada camada. PASS funcional local não equivale a todos os 38 cenários globalmente aceitos.

## Consumo e latência medidos

Dez amostras por versão, mesmo asset literal de fonte, bancos independentes e ordem alternada. CPU 100% representa um núcleo lógico. Os valores abaixo são médias das execuções; RSS e footprint são somas de processos, não RAM física exclusiva.

| Métrica | Original | V36 | Leitura |
|---|---:|---:|---|
| CPU média, janela visível | 53,383% | 1,220% | −52,163 pontos percentuais; redução observada de 97,7% |
| CPU média, minimizado | 53,522% | 1,037% | Redução observada; minimização nativa verificada |
| CPU média, restaurado | 53,652% | 1,038% | Redução observada após restore |
| Footprint somado no fim da janela visível | 932,32 MiB | 600,80 MiB | −331,51 MiB; redução observada de 35,6% |
| RSS somado no fim da janela visível | 1.314,45 MiB | 1.294,22 MiB | Diferença inconclusiva: intervalo pareado cruza zero |
| Spawn → endpoint UI/backend pronto | 2.285,44 ms | 2.530,17 ms | **+244,73 ms**, intervalo empírico [13,50; 466,91] ms |
| Submit → texto esperado completo do primeiro turno ACP visível | 390,61 ms | 537,26 ms | **+146,65 ms**, intervalo [55,99; 243,34] ms |
| Submit → texto esperado completo do primeiro turno HTTP visível | 1.051,12 ms | 977,37 ms | Diferença inconclusiva: intervalo [−267,31; 94,14] ms |

`acpFirstVisibleMs` e `httpFirstVisibleMs` se referem ao **primeiro turno**, esperando seu texto completo. Não medem primeiro token, paint ou latência exclusiva do provider. O startup mais rápido do orquestrador inclui diferenças de preflight e não demonstra startup mais rápido do produto.

A amostragem por identidade atribui a maior diferença de CPU aos **demais processos possuídos do Electron**: aproximadamente 52,31% → 0,22% na janela visível. Backend e processo MAIN somados ficaram próximos de 1%. Os registros não permitem separar GPU de renderer nessa categoria nem atribuir causalmente o ganho a uma única alteração.

Os intervalos vêm de bootstrap empírico pareado da **diferença média**, com 10.000 reamostragens e seed fixo, sem excluir outliers. Dez pares em host compartilhado não garantem cobertura estatística de 95% nem causalidade; autocorrelação e comparação de múltiplas métricas permanecem limitações. P95 de startup ficou indisponível por haver menos de 30 amostras por versão. Não houve GC forçado. **O gate global de não regressão de latência não está aprovado.**

Detalhes: [R02 e intervalos](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/analysis/r02-analysis.md), [atribuição de CPU](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/analysis/r02-cpu-attribution.md) e [achados para a próxima análise](evidence/lilka-performance-implementation-20261021/implementation/residual-analysis-v36.json).

## Mudanças por domínio

| Tasks | Implementação e prova local | Qualificação |
|---|---|---|
| H01–H08 | Ambientes privados, fixtures estritas, ownership/deadlines, falhas verificáveis, baseline original fixado, oráculos e attestation de inputs | Perfil macOS com Seatbelt externo; allowlist geral de loopback ausente, isolamento universal e plataformas nativas não aceitos |
| D01–D05 | Bootstrap por fases, catálogo paginado, cache por revisão, publicação recuperável, memória/outbox e hidratação limitada | Materialização warm sem conteúdo não significa boot inteiro sem I/O |
| U01–U09 | Fundos estáticos sem previews, polling compartilhado, editor lazy/retido, guests protegidos, flush/parser/Markdown incremental, histórico/detalhes paginados | Download Session isolado não substitui o guest empacotado normal; paint/GPU não medidos |
| A01–A06 | Budgets globais/subcaps, admissão/fences, suspensão do pai, canais limitados, journal, replay, estado normalizado e diálogo durável | Créditos lógicos não são teto de heap/RSS; custos residuais estão registrados |
| P01–P04 | ACP sob demanda, leitores limitados, cancelamento cooperativo e ownership até saída real, encerramento de descendentes | Não se presume comportamento de ACP/modelo externo nem runtime Windows/Linux |
| N01–N02 | Watchers compartilhados/filtrados, lotes de IPC/ícones e teardown | Variantes locais verificadas; sem extrapolação universal de CPU do kernel |
| R01–R02 | Integração local, comparação repetida, auditoria e revisão independente | Gates nativos/produção e custos de latência continuam explícitos |

O orçamento agregado de 32 MiB abrange as classes implementadas de payload e seus subcaps; pending, in-flight, closures, buffers e owners têm créditos/lifetimes próprios. A referência versionada ao journal preserva RAW canônico privado, owner/execution/watermark e contexto/export. A API pública de detalhes é `journal-redacted`, paginada e abortável; não troca silenciosamente o histórico completo por um preview.

Replay preserva epoch, sequência, partIndex e intervalos de origem: A seguido de commit(A+B) não duplica A nem perde B. O terminal depende da autoridade durável. Cancelamento distingue conteúdo provisório de prefixo confirmado; `runtime_restart` não provoca reenvio automático.

A carga nativa confirmou 2.000 resultados × 4 KiB, 6.004 parts/4.002 batches e 10.969.372 bytes RAW. Exports/reopens preservaram hashes e IDs. O orphan de banco parado é um caso separado do crash ativo; não foi apresentado como interrupção em cada um dos 2.000 resultados.

## Fechamento das provas locais adicionais

A revisão de cobertura exigiu três provas locais mais fortes. Elas foram executadas no **mesmo produto V36**; somente o harness foi ampliado. O CI original de 199 arquivos/1.135 testes e a attestation daquele snapshot permanecem preservados. O CI final de 202/1.147 e a nova attestation cobrem os inputs atuais. Não se afirma que os bytes do harness antigo e do novo são idênticos.

| Prova | Resultado real |
|---|---|
| Cold representativo | 1.028 skills/8.056 arquivos, 45.119.058 bytes presentes antes do primeiro processo empacotado; conteúdo, catálogo e oito intervalos CPU conferidos; cleanup 8/0 e HTTP sem sockets |
| Cold grande | 2.056 skills/16.112 arquivos, 90.238.116 bytes antes do primeiro processo; mesmos oráculos e cleanup 8/0 |
| Memória/outbox | Três scopes user/projeto com sharing ligado/desligado; SIGKILL com outbox pendente, retomada sem perda, edição externa com backend parado, retorno da UI e 11s sem regravação; cleanup 28/0 |
| Replay pela UI | Prefixo provisório A entregue, 1.401 frames retidos, desconexão literal, gap, journal HTTP e A→AB sem duplicação; A/B exatos após dois envelopes antigos originais e rota ABA; dois dispatches; cleanup 15/0 |

No cold, a migração legítima `originProjectId: NULL → projeto HOME privado` é a única transformação admitida, registrada com hashes antes/depois e de sua projeção esperada; IDs, demais campos e todos os bytes permanecem conferidos. Há zero geração/model-call nesses dois boots.

A CPU é medida por preload privado que encaminha o `performance.now` original e registra `process.cpuUsage` no mesmo timestamp/PID das fases. Os intervalos abrangem da primeira à última invocação e incluem outras threads/trabalho concorrente; são aninhados e **não aditivos nem exclusivos**. O observer introduz custo, portanto estes boots não aprovam comparação de latência. Foram 6.432/8.567 amostras, sem saturação ou falha. Para materialização, os intervalos foram 4.847/9.025 ms e CPU inclusiva 6.210/11.362 ms, respectivamente; isso não isola a causa dos aumentos encontrados no R02.

O replay real usa páginas de **batches inteiros**. A ressubscrição automática do tRPC conserva o input WS original `fromEventIndex=0`; o cursor que avança é o HTTP do journal. A prova inicial tem duas páginas/seis parts; o ledger final tem quatro páginas/11 parts, com encadeamento exato, conteúdo e nenhum duplicado. Não foi fabricada paginação parcial da UI para simular um contrato inexistente. O cursor intralote da API possui campanha separada.

A memória comprova estado/canônico, scopes e arquivo sem regravação; não mede uma reconciliação por ciclo, contagem exata de queries ou entrega de foco pelo OS. Os quatro negativos novos de harness permanecem arquivados: path de memória inválido, código de rejeição presumido, cursor WS presumido e cleanup HTTP. O cleanup de respostas pendentes também ganhou deadline e fixture de stall, com falha explícita e preservação do erro principal.

[Provas e negativos da extensão](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/README.md), [CI202](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/ci-desktop-ci-results.json), [auditoria de 301 checks](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/audit-extensions-v36-with-ci-final.json) e [attestation atual](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/current-input-attestation.json).

## Startup e correções encontradas durante a execução

PERF-58 passou a propagar a revisão correspondente aos bytes realmente publicados pelo cache. PERF-59 evita alterar `updatedAt` de projetos cujo emoji já é NULL. PERF-60 reconcilia novos stagings `next` órfãos com descritor válido e processo comprovadamente morto; preserva backups `previous`, symlinks, owners vivos, EPERM e artefatos legados desconhecidos.

Nos perfis pequeno/representativo/grande, o reboot da materialização registrou zero SELECT de conteúdo, zero leituras/escritas de conteúdo em filesystem e zero rebuilds. No grande, 2.056 skills/16.112 arquivos geraram 2.076 pacotes skipped, com fase de aproximadamente 1.030 ms. O bootstrap amplo ainda registrou 100 SELECTs de conteúdo e 365.898 bytes conhecidos; há 4.116 linhas sem contabilização completa de bytes. As fases são aninhadas e seus tempos não devem ser somados.

O erro macOS anexado era `EXC_BREAKPOINT/SIGTRAP`, com `Unable to find helper app`, no processo iniciado pelo harness. Os helpers existiam; Seatbelt negava metadados de seus ancestrais. O runner passou a permitir os metadados estritamente necessários e usar temporários/sockets privados. O erro não reapareceu nos percursos empacotados executados. Isso não diagnostica um crash independente da instalação pessoal.

Os negativos do harness também foram preservados: conexão CDP que não assentava após SIGKILL, âncora de journal baseada apenas em batches, seletor que confundia arquivo com Close, precondição de explorer restaurado e comparações de viewport usadas como prova de buffer. As regressões agora exigem identidade durável de chamadas, descarte de conexões tardias, navegação pública correta, wheel estabilizado e cópia nativa do buffer inteiro com sentinel contra clipboard antigo. Seis ciclos reais repetidos passaram antes dos soaks finais.

## O que os soaks comprovam e o que permanece aberto

As três execuções verificaram canonical, contagens, sequência de fixtures, budgets públicos, sete stages transitórios assentados e encerramento final de processos. **106 snapshots de transporte continham owners ativos** porque foram coletados após ACP/time com o chat montado, antes do teardown de rota. Os bytes e owners não foram subtraídos: permanecem como warnings, com `quietObserved=false`. Na janela de 30 minutos, os máximos foram cinco owners totais, quatro ativos e três conexões; a origem individual não foi capturada. Não existe prova de idle completo ou ausência de leak a partir desses snapshots.

Na janela de 60 minutos, as medianas dos cinco primeiros/últimos ciclos foram: DOM 1.488 → 9.560 nós, listeners 1.497 → 9.318, RSS somado 1.567,9 → 1.852,6 MiB. O dataset também cria projeto/agentes em cada ciclo e o snapshot antecede o teardown. Isso mede carga crescente; não isola retenção indevida. A próxima análise deve comparar catálogo fixo com catálogo crescente e capturar owners/objetos após detach real.

## Próxima rodada e gates restantes

O [backlog residual](evidence/lilka-performance-implementation-20261021/implementation/residual-analysis-v36.json) define cinco investigações reproduzíveis: spans do startup; primeira apresentação ACP/TTFT; proveniência/lifetime dos owners; memória com dataset fixo; e duas serializações temporárias limitadas usadas apenas para contar bytes. Estas últimas não violam o orçamento de payload retido; a estimativa de até 12 MiB temporários no pior caso não é uma medição de heap.

H01 permanece parcialmente implementado: sua política permite portas loopback dinâmicas e bloqueia defaults locais inventariados, mas não oferece uma allowlist geral. As portas internas do bundle são escolhidas depois de fixada a política herdada; restringi-las exige VM/network namespace privado ou novo contrato explícito de alocação e nova validação. O [diagnóstico arquitetural](evidence/lilka-performance-implementation-20261021/implementation/loopback-isolation-architecture-v36.json) registra esse limite real, sem declará-lo resolvido.

Não foram aceitos por inferência: Chromium com sandbox interno/configuração de produção, runtime e isolamento nativos Windows/Linux, PTY/TCC/captura, GPU/energia/temperatura e allowlist universal de loopback. As ventoinhas não foram medidas como variável térmica. `/Applications/Lilka.app` e os dados pessoais permaneceram fora desta implementação.

## Reproduzir e conferir

A partir da raiz do repositório:

```sh
bun --no-env-file test/harness/desktop/runner/run-ci-contracts.mjs
python3 docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/audit-archived-v36.py --inventory docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/inventory.json --output /tmp/lilka-audit-new-output.json
```

A auditoria recusa sobrescrever um output existente. O [manifesto SHA256](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/archive-sha256.json), a [attestation final dos inputs atuais](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/current-input-attestation.json), a [matriz de cenários](evidence/lilka-performance-implementation-20261021/implementation/scenario-coverage.json) e o [histórico preservado](evidence/lilka-performance-implementation-20261021/implementation/results-history-before-v36-final.md) completam a rastreabilidade. O CI executa testes; o auditor apenas lê evidências arquivadas.
