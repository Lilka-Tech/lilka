# Soak — análise descritiva

Estado do manifesto: `passed`; análise: `recorded-issue`.
Ciclos: 30/30; cleanup: `observed-zero-owned`.

| Métrica | n | Mediana primeiros 5 | Mediana últimos 5 | Delta | Inclinação/min | Máximo | Unidade |
|---|---:|---:|---:|---:|---:|---:|---|
| summedRssMiB | 30 | 1612.5156 | 1801.4688 | 188.9531 | 8.8096 | 1802.7969 | MiB |
| summedPhysicalFootprintMiB | 30 | 1369.4454 | 1529.8363 | 160.3909 | 5.0633 | 1539.7270 | MiB |
| backendRuntime.rssMiB | 30 | 760.4844 | 778.0000 | 17.5156 | 0.7780 | 778.2344 | MiB |
| backendRuntime.heapUsedMiB | 30 | 142.2474 | 148.0576 | 5.8101 | -0.0716 | 170.2518 | MiB |
| backendRuntime.heapTotalMiB | 30 | 164.1494 | 167.5693 | 3.4199 | 0.0794 | 171.1055 | MiB |
| backendRuntime.externalMiB | 30 | 32.2989 | 38.1527 | 5.8538 | 0.0021 | 53.6259 | MiB |
| backendRuntime.arrayBuffersMiB | 30 | 1.8529 | 1.8185 | -0.0344 | -0.0052 | 2.6229 | MiB |
| rendererHeap.usedSizeMiB | 30 | 37.2302 | 40.5310 | 3.3008 | 0.1758 | 67.9803 | MiB |
| rendererHeap.totalSizeMiB | 30 | 53.4375 | 59.9531 | 6.5156 | -0.0089 | 111.5938 | MiB |
| rendererHeap.embedderHeapUsedSizeMiB | 30 | 5.2631 | 11.4735 | 6.2104 | 0.2326 | 16.0138 | MiB |
| rendererHeap.backingStorageSizeMiB | 30 | 9.1479 | 9.1587 | 0.0108 | 0.0249 | 9.3738 | MiB |
| rendererDom.documents | 30 | 3 | 3 | 0 | 0.0013 | 4 | count |
| rendererDom.nodes | 30 | 1558 | 6396 | 4838 | 176.4656 | 6695 | count |
| rendererDom.jsEventListeners | 30 | 1700 | 6357 | 4657 | 174.4954 | 7201 | count |
| streams.aggregate.usedBytes | 30 | 92144 | 136160 | 44016 | 1450.4191 | 145736 | bytes |
| streams.aggregate.peakBytes | 30 | 335633 | 2740034 | 2404401 | 106295.4589 | 2740034 | bytes |
| streams.transport.usedBytes | 30 | 20736 | 28928 | 8192 | 526.0789 | 33280 | bytes |
| streams.transport.peakBytes | 30 | 44874 | 58624 | 13750 | 655.0814 | 58624 | bytes |
| streams.contextSource.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.contextSource.peakBytes | 30 | 7076 | 7096 | 20 | 0.6899 | 7096 | bytes |
| streams.dialogue.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.dialogue.peakBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.peakBytes | 30 | 0 | 832 | 832 | 37.0283 | 832 | bytes |
| streams.conversationLive.usedBytes | 30 | 71408 | 107232 | 35824 | 924.3402 | 125000 | bytes |
| streams.conversationLive.peakBytes | 30 | 71408 | 125000 | 53592 | 1570.4038 | 125000 | bytes |
| streams.journal.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.journal.peakBytes | 30 | 35349 | 131755 | 96406 | 4290.5378 | 131755 | bytes |
| streams.replay.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.replay.peakBytes | 30 | 918 | 1050624 | 1049706 | 46717.3368 | 1050624 | bytes |
| streams.runRetention.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.runRetention.peakBytes | 30 | 198630 | 1705440 | 1506810 | 67060.8029 | 1705440 | bytes |
| streams.acpRawReader.usedBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.acpRawReader.peakBytes | 30 | 2470 | 2470 | 0 | 0.0000 | 2470 | bytes |
| storage.logicalBytes | 30 | 314244 | 2437217 | 2122973 | 85652.9501 | 2594457 | bytes |
| storage.logicalRows | 30 | 208 | 1583 | 1375 | 55.3526 | 1687 | rows |
| dialogueStorage.logicalBytes | 30 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| dialogueStorage.logicalRows | 30 | 0 | 0 | 0 | 0.0000 | 0 | rows |
| cycleElapsedMs | 30 | 6822.9712 | 6152.0090 | -670.9621 | -14.8429 | 7221.2468 | ms |

Problemas registrados: CYCLE_1_OWNER_STAGE_NOT_IDLE, CYCLE_2_OWNER_STAGE_NOT_IDLE, CYCLE_3_OWNER_STAGE_NOT_IDLE, CYCLE_4_OWNER_STAGE_NOT_IDLE, CYCLE_5_OWNER_STAGE_NOT_IDLE, CYCLE_6_OWNER_STAGE_NOT_IDLE, CYCLE_7_OWNER_STAGE_NOT_IDLE, CYCLE_8_OWNER_STAGE_NOT_IDLE, CYCLE_9_OWNER_STAGE_NOT_IDLE, CYCLE_10_OWNER_STAGE_NOT_IDLE, CYCLE_11_OWNER_STAGE_NOT_IDLE, CYCLE_12_OWNER_STAGE_NOT_IDLE, CYCLE_13_OWNER_STAGE_NOT_IDLE, CYCLE_14_OWNER_STAGE_NOT_IDLE, CYCLE_15_OWNER_STAGE_NOT_IDLE, CYCLE_16_OWNER_STAGE_NOT_IDLE, CYCLE_17_OWNER_STAGE_NOT_IDLE, CYCLE_18_OWNER_STAGE_NOT_IDLE, CYCLE_19_OWNER_STAGE_NOT_IDLE, CYCLE_20_OWNER_STAGE_NOT_IDLE, CYCLE_21_OWNER_STAGE_NOT_IDLE, CYCLE_22_OWNER_STAGE_NOT_IDLE, CYCLE_23_OWNER_STAGE_NOT_IDLE, CYCLE_24_OWNER_STAGE_NOT_IDLE, CYCLE_25_OWNER_STAGE_NOT_IDLE, CYCLE_26_OWNER_STAGE_NOT_IDLE, CYCLE_27_OWNER_STAGE_NOT_IDLE, CYCLE_28_OWNER_STAGE_NOT_IDLE, CYCLE_29_OWNER_STAGE_NOT_IDLE, CYCLE_30_OWNER_STAGE_NOT_IDLE, CHECKPOINT_10_transport_NOT_IDLE_OR_UNAVAILABLE, CHECKPOINT_30_transport_NOT_IDLE_OR_UNAVAILABLE.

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
