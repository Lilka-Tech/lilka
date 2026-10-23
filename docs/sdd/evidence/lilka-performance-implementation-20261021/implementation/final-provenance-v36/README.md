# Proveniência final V36 — revisão de evidências locais

Auditoria final r4: **634 verificações,79 fontes,0erros**. Fonte V36 `3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96`. Conferiu20 campanhas locais únicas,17 da matriz,3 startup reais, upgrade original, CI199/1135,3soaks independentes10/30/60min e20 amostras R02/10pares. Hashes app/server/fonte, mesmo fontAsset literal e cleanup0 são requisitos explícitos, não derivados de nomes de diretório.

A auditoria é de proveniência e consistência do workload, **não** aceite global dos38SC, ausência de leak, equivalência de produção, p95 estatístico ou capacidades nativas Windows/Linux/Chromium interno.

## Interpretação dos snapshots de transporte

O CLI coleta recursos em onCycle após ACP e em onCheckpoint após team, antes de restaurar a rota e limpar editor/browser. Logo, esses snapshots observam frontend montado; transporte sem nenhum owner não era precondição do cenário. O analisador anterior acrescentava esse requisito e gerou r1/r2 negativos. Eles permanecem arquivados. R1 também apontava para fixture-records.json(objeto); inventoryr2 corrige para o array original soak-fixture-events.json, sem adaptar eventos.

A versão nova mantém o analisador estrito original como comportamento padrão e só interpreta a fase real mediante o parâmetro explícito `observation_scope=FOREGROUND_SCOPE`. **Importar o módulo e passar esse parâmetro** é o caminho usado pelo auditor e pelo gerador de derivados. Executar o script pela CLI existente continua usando o modo estrito original; não é equivalente ao import explícito foreground. Não existe flag oculta que conceda PASS.

Foreground exige os caps públicos originais, inteiros seguros não-bool, peak/used válidos, queuedPackets0, quotas SQL e estágios de payload já assentados0. Não subtrai bytes nem atribui os owners restantes a uma conexão presumida. Cada snapshot não-zero fica em foregroundOwnerWarnings, quietObserved=false e leakAbsenceEstablished=false. Na execução30min há máximos5owners brutos/4activeResultOwners/3connections: atribuição individual continua indisponível. Valores brutos dos106snapshots permanecem nos derivados e na auditoria.

Cinco negativos puros de metadados rejeitam False em liveScopes/liveQuestions, estágio acima do cap, fila não vazia e storage acima do cap. Essa checagem não executou produto, app ou modelo. Peer independente do backend aprovou a interpretação; o numeric guard final elimina a equivalência Python False==0.

## Arquivos

- inventoryr2 é a seleção final de paths; r1 permanece histórico.
- audit-r4 é a auditoria final; r1/r2 são negativos preservados, r3 antecede o último guard numérico.
- Os3pares JSON/Markdown são derivados descritivos dos manifests/relatórios/eventos originais; incluem hashes de entrada e do analisador.
- archive-manifest.json registra SHA256/bytes dos scripts e outputs copiados. As79 fontes originais continuam referenciadas nos relatórios; não foram modificadas ou removidas.

Nenhuma alteração de src/test/harness/manifest nem execução de app/teste de produto foi realizada nesta etapa. Documentos autoritativos de plano/status/issues permanecem sob ownership do root.
