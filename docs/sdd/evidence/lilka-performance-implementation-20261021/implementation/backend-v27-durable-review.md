# Revisão independente de evidências duráveis V27

Revisão somente de artefatos e código do oráculo. Nenhum aplicativo, teste, build ou query no banco ativo foi executado. Source V27: `4dfd8cbe68cb2cb85ba726d934121d97004926c4ddd05e9799ed31b7b84656aa`. O CI 173/951 PASS é evidência separada dos caminhos L2 abaixo.

## Cancelamento de um time sem afetar outro — DZiZ90

`team-paired-cancel.json` passou. O worker A tinha prefixo no journal próprio antes do cancelamento. O oráculo exige, depois do cancelamento, canônico igual ao journal confirmado e receipts cancelados com os mesmos IDs/user messages, sem dispatch extra. O time B preservou a hierarquia e terminou com 3 resultados e 2 receipts concluídos. A revisão do código confirmou que uma falha na igualdade canônica muda o relatório para failed antes de salvá-lo.

Os counters finais registrados deixam journal, runRetention, channels, dialogue, contextSource e acpRawReader em zero. O live cache e os owners de transporte ainda aparecem explicitamente; não foram subtraídos ou apresentados como zero. A campanha cobre HTTP+HTTP. O próprio relatório deixa ACP longo para outra lane.

Limite de auditabilidade: o artefato salva diagnóstico do prefixo anterior, mas não a fotografia integral do canônico posterior. A igualdade posterior foi exigida pelo oráculo executado; esta revisão não pode recomputar o hash desse canônico somente a partir do relatório compacto. Isso não é evidência de defeito no produto.

## Dois SIGKILLs e filho inline sem generation_run — neRCk8

`inline-child-restart.json` registra 2 reinícios, ambos com UI observada. O filho continua sem run row próprio, mas seu trace/model call/journal próprios são duráveis. A revisão comparou os batches anteriores e finais: identidade, range e digest são idênticos; todos os declared digests coincidem com actualDigest.

O canônico failed tem 38 bytes e SHA-256 `9c094cbedea737f05df85c3c4982d5c71e2bb08d7f1c449a8986283513672fcc`, igual ao texto confirmado esperado. Assistant UUID, generationRunId, os 3 modelCallIds e os 2 receiptIds permanecem iguais nas duas recuperações. Os 3 traces estão failed, os 3 model calls abandoned e os receipts failed/runtime_restart; o receipt do worker contém o mesmo prefixo. Nenhuma nova inferência foi necessária. Esse é o fluxo HTTP inline de uma camada leader/worker; não generaliza para todas as topologias ou engines.

## Renderer pausado e writer SQLite real bloqueado — 0NYzAn

`storage-pressure.json` registra dois casos: retomada com 393800 bytes/10 batches e cancelamento com 49236 bytes/2 batches. Cada caso tem exatamente 1 request. O writer percorre ready→held→closed; a fotografia enquanto bloqueado conserva crédito positivo no journal e em runRetention, com agregado abaixo de 32 MiB. Não se inferiu liberação a partir de um timeout.

O relatório compacto registra identidade canônica e contagem confirmada, mas não todos os hashes da fotografia final. O oráculo exige prefixo/canônico antes de retornar passed. Este cenário não é o teste physical FULL, coberto separadamente.

## SQLITE_FULL físico e recuperação sem redispatch — yn5gL4

`storage-physical-full.json` registra SQLITE_FULL do backend real, correlacionado à conversa no mesmo log. O volume privado tinha apenas 1 MiB livre após o filler. A numeração enum SQLite 13 não é apresentada como errno observado. O checkpoint anterior à pressão tem busy=0/log=0.

O estado final contém 1 assistant failed e 1 run error. Journal e canônico têm 229732 bytes e o mesmo SHA-256 `04a1759ec710a90aecf5a89ae8c0920a58bbeaee7b98ac3cae4b2d17b69db97f`. São 5 batches, ranges contíguos 0–3, 4–10, 11–17, 18–24 e 25–31. Todos os predicados finais estão true: prefixo imutável, journal válido, prefixo confirmado, final proibido ausente, um assistant failed, canônico igual ao journal, um run error. Há exatamente 1 request e nenhum hook privado de fault.

Limite: este artefato não inclui a fotografia final completa dos estados de trace/model call; esses estados têm cobertura local própria, mas não devem ser atribuídos a esta fotografia L2. Permanent FULL e I/O que nunca assenta continuam falhas explícitas, não garantias de recuperação.

## Cursor dentro de um batch e UI final — YzrbGJ

`replay-intralot.json` comprova cursor público `(executionId, afterSequence=6, afterPartIndex=0)` com sufixo exato dos parts 1–7 do mesmo executionId; epoch inválido foi rejeitado. O aplicativo mostra um assistant com text/reasoning/text esperados e há exatamente 1 dispatch.

O relatório declara `uiPartialBatchCursor:false`: a evidência é do cursor de protocolo mais a UI final, não de um cursor parcial observado na UI. ABA na UI, histórico longo e múltiplos task observers são declarados pendentes nesta lane. Outras campanhas em execução podem cobrir essas variantes; esta revisão não as antecipa.

## ACP cooperativo — TYJjwz

A lane V27 policy é anterior a algumas retakes funcionais, mas usa a mesma fonte do receipt V27. Seu protocolo estrito registra `session/cancel`, human wire cancel exato, observação de cancel da sessão e `turn-complete(cancelled:true)` antes de SIGTERM/exit0. O detalhamento está em `perf51/README.md`. Cleanup supervisor 31/0 é prova do conjunto owned rastreado, não de todos os hooks nativos.

Não identifiquei violação durável concreta nos artefatos revisados. Os limites acima descrevem o que cada evidência permite concluir; não declaram aceite integral do plano nem performance medida por estas campanhas funcionais.
