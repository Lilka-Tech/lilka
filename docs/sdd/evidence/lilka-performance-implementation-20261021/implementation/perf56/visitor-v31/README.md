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
