# Soak — análise descritiva

Estado do manifesto: `passed`; análise: `recorded-soak-and-oracles-consistent`.
Ciclos: 10/10; cleanup: `observed-zero-owned`.

| Métrica | n | Mediana primeiros 5 | Mediana últimos 5 | Delta | Inclinação/min | Máximo | Unidade |
|---|---:|---:|---:|---:|---:|---:|---|
| summedRssMiB | 10 | 1588.2656 | 1281.1719 | -307.0938 | -30.9602 | 1636.7188 | MiB |
| summedPhysicalFootprintMiB | 10 | 1308.1315 | 1633.5705 | 325.4390 | 44.2500 | 1677.4142 | MiB |
| backendRuntime.rssMiB | 10 | 740.8906 | 501.4219 | -239.4688 | -31.5981 | 743.0469 | MiB |
| backendRuntime.heapUsedMiB | 10 | 141.7840 | 141.8719 | 0.0880 | -2.5851 | 170.4185 | MiB |
| backendRuntime.heapTotalMiB | 10 | 165.7051 | 165.0137 | -0.6914 | -0.1657 | 167.0283 | MiB |
| backendRuntime.externalMiB | 10 | 31.8302 | 32.3708 | 0.5405 | -1.9036 | 53.8475 | MiB |
| backendRuntime.arrayBuffersMiB | 10 | 1.8402 | 1.7940 | -0.0463 | -0.0397 | 2.4277 | MiB |
| rendererHeap.usedSizeMiB | 10 | 36.7679 | 40.4576 | 3.6898 | 0.4932 | 43.2683 | MiB |
| rendererHeap.totalSizeMiB | 10 | 53.6875 | 53.4375 | -0.2500 | -1.6970 | 88.7500 | MiB |
| rendererHeap.embedderHeapUsedSizeMiB | 10 | 6.2625 | 6.9684 | 0.7059 | 0.2383 | 11.6779 | MiB |
| rendererHeap.backingStorageSizeMiB | 10 | 9.1537 | 9.1499 | -0.0039 | 0.2058 | 9.1904 | MiB |
| rendererDom.documents | 10 | 2 | 3 | 1 | 0.1574 | 3 | count |
| rendererDom.nodes | 10 | 1635 | 3147 | 1512 | 301.7260 | 3491 | count |
| rendererDom.jsEventListeners | 10 | 1984 | 3156 | 1172 | 260.6109 | 4506 | count |
| streams.aggregate.usedBytes | 10 | 83952 | 119728 | 35776 | 7694.3382 | 137544 | bytes |
| streams.aggregate.peakBytes | 10 | 327445 | 381037 | 53592 | 10294.0558 | 381037 | bytes |
| streams.transport.usedBytes | 10 | 12544 | 12544 | 0 | 0.0000 | 12544 | bytes |
| streams.transport.peakBytes | 10 | 38400 | 38400 | 0 | 0.0000 | 38400 | bytes |
| streams.contextSource.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.contextSource.peakBytes | 10 | 7080 | 7084 | 4 | 1.1669 | 7096 | bytes |
| streams.dialogue.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.dialogue.peakBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.peakBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.conversationLive.usedBytes | 10 | 71408 | 107184 | 35776 | 7694.3382 | 125000 | bytes |
| streams.conversationLive.peakBytes | 10 | 71408 | 125000 | 53592 | 10294.4195 | 125000 | bytes |
| streams.journal.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.journal.peakBytes | 10 | 35349 | 35349 | 0 | 0.6023 | 35360 | bytes |
| streams.replay.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.replay.peakBytes | 10 | 918 | 918 | 0 | 0.0000 | 918 | bytes |
| streams.runRetention.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.runRetention.peakBytes | 10 | 198630 | 198630 | 0 | 0.4928 | 198639 | bytes |
| streams.acpRawReader.usedBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.acpRawReader.peakBytes | 10 | 2470 | 2470 | 0 | 0.0000 | 2470 | bytes |
| storage.logicalBytes | 10 | 314244 | 707184 | 392940 | 78752.8028 | 864392 | bytes |
| storage.logicalRows | 10 | 208 | 468 | 260 | 52.1079 | 572 | rows |
| dialogueStorage.logicalBytes | 10 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| dialogueStorage.logicalRows | 10 | 0 | 0 | 0 | 0.0000 | 0 | rows |
| cycleElapsedMs | 10 | 6599.3643 | 6659.6856 | 60.3213 | -125.0601 | 9175.2006 | ms |

Problemas registrados: nenhum nas verificações disponíveis; campos ausentes continuam indisponíveis.

Limitações:
- Descriptive observations of this workload/build only; no proof of absence/presence of a leak.
- Native/resource snapshots are collected in onCycle before editor/browser route teardown. Cycle-end offset is a proxy for their time, not an exact native sample timestamp; later residency/SQLite checks are separate observations.
- No p95/p99 or statistical production acceptance is inferred from cycle count or a single soak.
- Summed RSS/physical footprint is not exclusive physical RAM; identities, process churn, GC and caches can change sums.
- Polling misses intermediate peaks and exited processes. Stage peakBytes is a cumulative accounting high-water mark, not a per-cycle physical heap peak.
- Logical storage growth can be intentional durable retention; logical bytes/rows are not SQLite/WAL/index/filesystem size.
- Only fields actually recorded are analyzed. Missing metrics/cleanup are unavailable, never silently zero.
- Runtime/CDP heap and DOM counters do not imply exclusive physical RAM or leak classification. Metrics absent in older runs remain unavailable.
- Nonzero retained conversationLive/aggregate bytes may be intentional ring retention; journal/channels/replay/runRetention/dialogue require separate owner-idle evidence.

## Foreground: transporte não quieto

Scope explícito `v36-cli-onCycle-and-checkpoint-before-route-teardown`. 11 snapshots coletados antes do teardown de rota; quietObserved=false. Máximos brutos: owners=3, activeResultOwners=2, connections=1. Nenhum byte foi subtraído. A identidade dos owners adicionais não está atribuída por esses contadores. O contrato de limites, filas vazias, storage, estágios de payload sem trabalho e cleanup final foi verificado; isso não comprova ausência de leak nem aceite nativo/produção. Consulte foregroundOwnerWarnings no JSON para todos os valores brutos.
