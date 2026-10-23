# PERF56 — journal keyset e ownership da leitura, V30

Validação local privada: 54 testes, 0 falhas em seis arquivos. O log final está em `focused-54-final.log`. Essa validação não iniciou app packaged ou provider real.

O visitor pinned usa seek por trace/event sequence e desempate físico. O caminho legado sem evento mantém seek por rowid. O predecessor usa o índice execution/call/partIndexStart, com rowid anterior e event sequence anterior no caminho pinned. Duplicação de início, overlap, ordem invertida e predecessor futuro não se tornam prefixos válidos.

A leitura interna usa sessão opaca: validação completa do ledger uma vez; identidade, proprietário, referência e anchor revalidados por página; digest, ranges e cursor preservados. A sessão aceita no máximo uma página em voo e aguarda o sink real mesmo quando seu caller não aguardou a Promise da página. RPCs públicos isolados mantêm validação completa. O limite da página e os budgets replay/global não aumentaram.

## Medição descritiva

Fixture SQLite real: 4002 batches, cada uma com resultado Unicode de 4096 bytes, totalizando 16392192 bytes de resultados. Uma rodada local comparou metadados em toda a travessia: antigo 1859,03 ms; keyset 63,32 ms. Não é campanha estatística nem gate causal de performance.

Os SELECT com corpos foram medidos em **três páginas representativas apenas**, no início, meio e fim, com quatro batches por página. Tempos antigos: 3,25/2,31/1,73 ms; keyset: 0,129/0,151/0,215 ms. CPU user/system por amostra está em microssegundos no JSON. **Não foi medida uma travessia integral before/after com corpos.** O novo visitor percorreu e validou os 4002 corpos; essa prova funcional não fornece comparação integral cronometrada.

EXPLAIN antigo: rescan de sequence desde o início e TEMP B-TREE para ORDER BY completo. Query keyset com corpos: seek de sequence limitado, sem ORDER BY temporário completo nesta fixture. Os planos são do visitor/benchmark; não foi capturado EXPLAIN adicional do reader público. A fonte do reader também usa event-first CROSS JOIN e limite inferior de sequence.

O maxRSS de 226304 KiB é o pico cumulativo do processo, incluindo preparação da fixture e testes anteriores. Não mede delta RSS de query nem demonstra a causa do pico RSS observado no app. Nenhum ganho de energia, GPU ou temperatura, nem ausência universal de leak, foi inferido.

## Aceitação restante

A validação packaged V30 cabe ao root e permanece pendente nesta evidência. Gates de plataforma e flags Chromium são distintos. O novo harness RAW-orphan 2000×4KiB foi entregue ao backend em WIP; estes 54 testes não constituem sua validação packaged. Nenhum SC global é declarado full-pass.

## Atualização V31 — comparação integral e quatro consultas densas

`focused-v31-53-final.log` registra **53 testes aprovados**: reader24, boot RAW4, boot legado16 e context/export/atomicidade9. O comparator preserva o método V30 antes da mudança. No mesmo SQLite privado com4002batches, o visitor TypeORM completo passou de9006 para1002queries:699,25→237,46ms; CPU user+system943,52→281,59ms. Ambos produziram o mesmo SHA de4002partes e16754154bytes de corpos transferidos. Esta comparação integral é distinta das três páginas de SQL-template do antecedente V30.

A instrumentação por SQL encontrou outra causa local concreta: consultas de metadata escolhiam o índice denso `(executionId,modelCallId)` por evento, em vez do índice pontual de `eventId`. Apenas CROSS JOIN não resolveu: uma rodada intermediária manteve15,59s de reader. A versão final força `IDX_response_part_batch_eventId`, já existente na entidade e migração002, para o caminho pinned. Não cria índice novo em produção, não aumenta páginas ou créditos e falha explicitamente se o índice obrigatório estiver ausente. A consulta de identidade do cursor retorna no máximo duas linhas e exige exatamente uma, recusando evento duplicado sem materialização ilimitada.

**Reader completo antes/depois:**32023queries em ambas as versões,4002partes e16754154bytes com SHA idêntico. Wall22,143→3,139s; CPU user+system22,892→3,930s. A contagem de callbacks não mudou; os planos e tempos por SQL demonstram a diferença de acesso nesta fixture. Factory capture completa, incluindo inventário e visitor, levou214,86ms nessa mesma fixture. Esse resultado não explica por si só os22,4s de CPU observados na fase terminal do app V30. A próxima medição packaged precisa observar essa fase separadamente.

Os arquivos `v31-complete-typeorm-comparisons*.json` contêm medições e EXPLAIN por SQL. O JSON bruto preserva um booleano antigo `fullBodyTraversalBeforeAfter:false`, originalmente referente às três páginas de SQL-template. Os arrays de comparações TypeORM completos foram executados e validados; o relatório derivado explica o escopo, e o teste foi corrigido para distinguir os dois tipos de medição nas próximas execuções. Nenhuma medição bruta foi alterada para fabricar resultado.

Dois negativos de desenvolvimento foram preservados: um matcher Bun aguardava a operação antes de liberar sua própria barreira, causando timeout; outro comparator inicialmente não reescreveu um import relativo. Ambos eram falhas do harness, foram corrigidos e não constituem evidência de lentidão do visitor, falha do produto ou OOM. O teste final comprova crédito mantido durante callback assíncrono e liberado somente após settlement/rejeição.

Comparações são uma rodada descritiva, com caches compartilhados e ordem fixa. Picos RSS cumulativos incluem fixture e execuções anteriores. Nenhum ganho estatístico, térmico ou energético, nem aceitação packaged V31, foi declarado.

## Evidência packaged V31 — variantes efetivamente executadas

A aceitação packaged antes pendente nesta nota foi executada para as variantes abaixo. Isso não converte os antecedentes V30 em positivos e não declara a CI completa atual aceita. Os dois relatórios identificam a mesma fonte `df914a3e801c05a4610adf0e510b75661984515e4437c8734de0025a95536dce` e server SHA `6a2ec0db35ddeb39f7dadeae57a95c6143bc9644e524cf4ed0895c2f06abb9ab`.

### Native pressure e referência canônica

`../candidate-v31-local-acp-native-pressure/` preserva os artefatos da execução real `4bxrDQ`. O relatório packaged terminou `quality-passed-performance-inconclusive`; a lane funcional terminou `passed`, com cleanup de 46 processos owned e zero restantes.

- 2.000 resultados nativos de exatamente 4.096 bytes UTF-8: 8.192.000 bytes de resultados, 6.004 partes originais, 4.002 batches e 10.969.372 bytes de corpos canônicos. O visitor independente confirmou digest, ranges e ownership; SHA das partes `cc142effdf67358bed5500322587b4083fa5558407c016f6251ea2e7c7d9d3e0`.
- A mesma mensagem completed e sua referência/anchors/ledger sobreviveram a **dois SIGKILL owned reais depois da conclusão**, com IDs e linhas canônicas inalterados. Cada reabertura validou narrativa na UI e três páginas públicas redacted, além de JSON e Markdown completos. Os dois exports continham todas as 6.004 partes e o mesmo SHA, sem nova inferência. A fixture permaneceu observável por health probes correlacionados.
- Os 6.004 índices estavam committed aos 32.511,47 ms da submissão; a mensagem terminal durável foi observada aos 33.983,03 ms, aproximadamente 1.471,56 ms depois. É uma observação de uma campanha, sem distribuição estatística ou atribuição térmica. O deadline funcional explícito era 120 s; `performanceAcceptance:false` permanece correto.
- A medição quiet ocorre **depois de fechar o foreground por navegação real para `about:blank`**. Nos dois reboots, transport tinha apenas o observador de 4.352 bytes, `activeResultOwners=0`, `connections=0` e `queuedPackets=0`. Journal, replay, runRetention, contexto e raw reader foram liberados. O cache live limitado é exposto separadamente; o agregado não foi falsamente zerado. Nada disso afirma que um chat montado não possa manter metadata de subscription legítima.

### Recuperação órfã RAW, variante distinta

`raw-orphan-pressure.json`, na mesma campanha, comprova uma conversa nova criada pela API normal e uma **fixture explícita de banco parado**, não um SIGKILL durante provider ativo. Ela começa sem assistant e com run/trace/call em andamento, 6.003 partes confirmadas, 376 batches, 9.263.426 bytes canônicos e todos os 2.000 resultados de 4 KiB. Não inclui finish packet do provider.

Dois boots materializaram e preservaram a mesma assistant failed, referência e anchors; run `error/runtime_restart`, call `abandoned` e trace failed. User, principal, conversation e IDs também permaneceram exatos. SHA de partes `b477703be0b5f344b96fb232697ce96231bccd9116cb1618c15ffe86a0589ab5` e SHA do ledger `2ecee63024e1c12a67c79fd54f6f7b07d25be4eed10c2abd43fbf37dcaacb80b` permaneceram iguais. JSON/Markdown e três páginas públicas preservaram o conteúdo nos dois boots, com zero dispatch de provider. `canResend=1` autoriza reenvio explícito pelo usuário; não houve reenvio automático.

A comparação de export público redacted com o conteúdo RAW vale para esta fixture sintética **sem segredos**. Não afirma que um export público deva divulgar credenciais removidas por redaction.

### Política ACP e cancelamento cooperativo

`../candidate-v31-local-acp-policy/` preserva `QPL88k`: nove casos funcionais aprovados, cleanup 43 owned e zero restantes. Cobre initialize transient com três tentativas e um prompt, auth terminal sem prompt, resposta humana real na UI com stale response recusada, cancelamento de pergunta humana, setup deadline sem prompt, cancelamento após erro de initialize, fallback ACP→modelo local, Router model-only recusando ACP sem dispatch e fallback indisponível terminal.

O registro estrito de cancelamento humano contém `session/cancel`, `human-cancel-wire-matched`, `human-session-cancel-observed`, resposta cancelada exata e `turn-complete` com `cancelled:true`. Portanto esta variante prova cancelamento cooperativo real, além de eventual saída do processo. O caso de cancelamento após erro de initialize observa 1,5 s sem nova tentativa, mas não afirma que o cancelamento venceu uma tentativa já concedida.

## Limites e verificações ainda distintas

Essas duas campanhas não provam SIGKILL **durante** a geração deste transcript de 2.000 resultados: o SIGKILL real ocorre depois de completed, e a lane de órfão ativo é uma fixture de banco parado, explicitamente rotulada. Também não executam cancelamento ativo de 2.000 resultados; o cancelamento ACP observado é o caso de pergunta humana. Provas de cancel/restart de child, quota, FULL físico e demais variantes devem ser atribuídas aos próprios artefatos, não inferidas deste resultado.

A campanha é fixture local de protocolo/provider, não 2.000 efeitos de ferramentas Lilka. Não prova condições de todos os providers externos, backpressure arbitrário ou plataformas Linux/Windows nativas. Orçamentos são contabilidade lógica conservadora, não um limite físico universal de heap/RSS. CI completa atual, pipeline restante, idle, repetições e soaks são gates separados sob coordenação do root.

## Atualização V32 — campanha sem profiler e CI atual

A fonte V32 `0d89420b5067f924ba182590f7780851ed952107bf27c053e2aaf483d9379b17` passou a CI atual de183arquivos/1033testes, com attestation de inputs inalterados (`../desktop-ci-results-v32-r2.json`). Isso é prova de CI, não fechamento global do plano. O antecedente negativo V32r1 permanece separado.

A campanha packaged **g2DUvg**, sem profiler, passou o caso native e todas as extensões. Preservou6004partes/4002batches/10.969.372bytes canônicos,2000resultados×4096bytes, ledger/anchors/IDs nos dois SIGKILL reais após completed, JSON e Markdown completos antes e após os dois reboots, narrativa e três páginas públicas redacted. O SHA das partes dessa execução foi `4564eb74434e8ba6c7ea9c9eb628bc5cafcb6ecc65dedbadd9dbc3a99b8d2ead`; não se exige SHA igual ao V31 porque metadata do protocolo pertence a cada execução. Dentro da execução, todos os exports/reboots preservam o SHA exato.

A lane separada stoppedDBRAWorphan passou dois boots com6003partes e todos os2000resultados. SHA `b477703be0b5f344b96fb232697ce96231bccd9116cb1618c15ffe86a0589ab5`, assistantfailed estável, run `error/runtime_restart`, `canResend=1`, call abandoned e nenhum novo dispatch. A referência e export não foram substituídos por arrays vazios. Continua uma fixture de banco parado, não um SIGKILL literal durante inferência ativa.

Tempos observados desde a submissão: raw6004committed aos**23.555,34ms**, terminal canônico aos**24.256,15ms**; intervalo aproximado**700,81ms**. O V31 teve coleta intrusiva `/usr/bin/sample`; comparar seus33,98s diretamente aos24,26s V32 não demonstra ganho causal do sizing ou de outra função. Não há distribuição/p95 ou equivalência térmica/energética nesta única rodada.

A fase de export/reopen do completed, entre24.879,60ms e143.433,06ms, durou aproximadamente**118,55s**. Inclui seis exports completos (JSON+Markdown antes/depois de dois reboots), dois restarts, provas UI, health e quiescence. Existe custo residual observável, mas essa instrumentação não atribui os118s ao export, ao SQLite, ao boot ou a uma função específica. A fase posterior de dois boots da fixture órfã durou cerca de17,52s. Nenhuma otimização foi realizada durante o congelamento de medição.

O relatório packaged terminou `quality-passed-performance-inconclusive`; a lane funcional passou, `performanceAcceptance:false`, cleanup48owned/0restantes. O último snapshot foreground-closed tinha aggregate4352B, todos dos4352B do observador transport; context/dialogue/channels/live/journal/replay/runRetention/rawreader estavam0. Isso é snapshot lógico de quiescência após unmount, não medida física de heap nem promessa de zero metadata em chat montado.

**10Lpcx** passou a política ACP atual, incluindo retry/auth/human response, stricthuman cancellation e fallback, comcleanup38owned/0restantes. Essas lanes não transformam todos os cenários de cancelamento/activecrash em aprovados. Matrix final, upgrade, idle, repetições, soaks independentes e R02 continuam gates coordenados separadamente. Nenhum resultado parcial foi promovido a full-plan acceptance.
