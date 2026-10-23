# R02 V36: análise independente local

20 amostras reais,10 pares AB/BA, sem exclusões. Cada report original foi relido, hash registrado, cleanup0 confirmado, mesmo arquivo de fonte confirmado e idle snapshot comparado ao resumo. Zero warnings de identidade nas60 janelas. Não é aceite de produção.

| Métrica | Baseline média | Candidato média | Delta candidato−baseline | IC bootstrap empírico da média |
|---|---:|---:|---:|---|
| startupReadyMs (ms) | 2285.44 | 2530.17 | +244.73 | [13.499954000010622, 466.90928719995827] |
| acpFirstVisibleMs: turno completo visível (ms) | 390.61 | 537.26 | +146.65 | [55.98805860000975, 243.34186669999] |
| httpFirstVisibleMs (ms) | 1051.12 | 977.37 | -73.75 | [-267.3089127000336, 94.13701669991988] |
| httpFirstDurableMs (ms) | 1064.56 | 980.83 | -83.73 | [-273.1200085000834, 76.18539569996301] |

## visible
CPU médio: 53.383% → 1.220% de um núcleo. RSS somado: 1314.45 → 1294.22 MiB. Footprint somado: 932.32 → 600.80 MiB. JS heap ao fim: 28.71 → 16.73 MiB.

## hidden
CPU médio: 53.522% → 1.037% de um núcleo. RSS somado: 1303.83 → 1219.90 MiB. Footprint somado: 925.30 → 617.16 MiB. JS heap ao fim: 29.01 → 16.80 MiB.

## restored
CPU médio: 53.652% → 1.038% de um núcleo. RSS somado: 1302.04 → 1222.83 MiB. Footprint somado: 925.11 → 605.70 MiB. JS heap ao fim: 28.74 → 16.85 MiB.

O candidato apresenta aumento local de startupReady (~245ms) e primeiro turno ACP com o texto esperado completo visível (~147ms); intervalos empíricos da média ficam acima de zero. As diferenças HTTP têm intervalos que cruzam zero. CPU ociosa e footprint caem nas três janelas; RSS é mais variável. orchestratorToReady inclui preparação do harness e não deve substituir startupReady como tempo do app.

Os ICs usam10000 reamostragens dos pares completos com seed20261021. Amostra pequena, host compartilhado, dependência serial, estado térmico/cache e ordem fixa podem tornar os intervalos otimistas. Sem correção de múltiplas comparações e sem atribuição causal a um componente. p95 de startup indisponível:10<30 por versão.

Continuam independentes os gates de sandbox Chromium normal, Windows/Linux nativos, permissões TCC/capture, GPU/energia e métricas de produção. A análise não mede ventoinhas.

`acpFirstVisibleMs` mede submit até `getByText(turn.expected,{exact:true})` visível em quality-smoke.mjs:76. Não é TTFT/primeiro token nem paint.
