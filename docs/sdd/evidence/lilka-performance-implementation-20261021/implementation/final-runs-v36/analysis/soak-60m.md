# Soak — análise descritiva

Estado do manifesto: `passed`; análise: `recorded-issue`.
Ciclos: 60/60; cleanup: `observed-zero-owned`.

| Métrica | n | Mediana primeiros 5 | Mediana últimos 5 | Delta | Inclinação/min | Máximo | Unidade |
|---|---:|---:|---:|---:|---:|---:|---|
| summedRssMiB | 60 | 1567.8906 | 1852.5625 | 284.6719 | 5.1129 | 1863.9531 | MiB |
| summedPhysicalFootprintMiB | 60 | 1353.2580 | 1538.1490 | 184.8910 | 3.2144 | 1580.3052 | MiB |
| backendRuntime.rssMiB | 60 | 709.0938 | 746.3906 | 37.2969 | 0.5684 | 746.5000 | MiB |
| backendRuntime.heapUsedMiB | 60 | 142.9953 | 149.9706 | 6.9753 | 0.0507 | 170.6722 | MiB |
| backendRuntime.heapTotalMiB | 60 | 161.4844 | 167.0225 | 5.5381 | 0.0924 | 168.7393 | MiB |
| backendRuntime.externalMiB | 60 | 33.0927 | 39.8754 | 6.7826 | 0.0645 | 54.4933 | MiB |
| backendRuntime.arrayBuffersMiB | 60 | 1.8339 | 1.8012 | -0.0327 | -0.0016 | 2.5878 | MiB |
| rendererHeap.usedSizeMiB | 60 | 37.4934 | 46.0546 | 8.5612 | 0.0982 | 73.5412 | MiB |
| rendererHeap.totalSizeMiB | 60 | 51.1875 | 65.5156 | 14.3281 | 0.1374 | 126.6094 | MiB |
| rendererHeap.embedderHeapUsedSizeMiB | 60 | 5.1060 | 14.6609 | 9.5549 | 0.1511 | 24.5051 | MiB |
| rendererHeap.backingStorageSizeMiB | 60 | 9.1504 | 9.1628 | 0.0124 | 0.0067 | 9.4367 | MiB |
| rendererDom.documents | 60 | 3 | 3 | 0 | 0.0005 | 4 | count |
| rendererDom.nodes | 60 | 1488 | 9560 | 8072 | 115.9786 | 11504 | count |
| rendererDom.jsEventListeners | 60 | 1497 | 9318 | 7821 | 113.8865 | 13529 | count |
| streams.aggregate.usedBytes | 60 | 83952 | 119776 | 35824 | 192.0357 | 137544 | bytes |
| streams.aggregate.peakBytes | 60 | 327441 | 2731874 | 2404433 | 33073.6116 | 2731874 | bytes |
| streams.transport.usedBytes | 60 | 12544 | 12544 | 0 | 0.0000 | 12544 | bytes |
| streams.transport.peakBytes | 60 | 36938 | 42496 | 5558 | 115.9414 | 42496 | bytes |
| streams.contextSource.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.contextSource.peakBytes | 60 | 7076 | 7100 | 24 | 0.3549 | 7100 | bytes |
| streams.dialogue.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.dialogue.peakBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.peakBytes | 60 | 0 | 832 | 832 | 11.5568 | 832 | bytes |
| streams.conversationLive.usedBytes | 60 | 71408 | 107232 | 35824 | 192.0357 | 125000 | bytes |
| streams.conversationLive.peakBytes | 60 | 71408 | 125000 | 53592 | 419.2530 | 125000 | bytes |
| streams.journal.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.journal.peakBytes | 60 | 35349 | 136123 | 100774 | 1448.3207 | 136123 | bytes |
| streams.replay.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.replay.peakBytes | 60 | 918 | 1050624 | 1049706 | 14580.7863 | 1050624 | bytes |
| streams.runRetention.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.runRetention.peakBytes | 60 | 198630 | 1705440 | 1506810 | 20930.1116 | 1705440 | bytes |
| streams.acpRawReader.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.acpRawReader.peakBytes | 60 | 2470 | 2470 | 0 | 0.0000 | 2470 | bytes |
| storage.logicalBytes | 60 | 314244 | 4953491 | 4639247 | 84739.5090 | 5110731 | bytes |
| storage.logicalRows | 60 | 208 | 3218 | 3010 | 54.9096 | 3322 | rows |
| dialogueStorage.logicalBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| dialogueStorage.logicalRows | 60 | 0 | 0 | 0 | 0.0000 | 0 | rows |
| cycleElapsedMs | 60 | 6122.5197 | 6151.6900 | 29.1703 | 9.8696 | 6810.5598 | ms |

Problemas registrados: CYCLE_1_OWNER_STAGE_NOT_IDLE, CYCLE_2_OWNER_STAGE_NOT_IDLE, CYCLE_3_OWNER_STAGE_NOT_IDLE, CYCLE_4_OWNER_STAGE_NOT_IDLE, CYCLE_5_OWNER_STAGE_NOT_IDLE, CYCLE_6_OWNER_STAGE_NOT_IDLE, CYCLE_7_OWNER_STAGE_NOT_IDLE, CYCLE_8_OWNER_STAGE_NOT_IDLE, CYCLE_9_OWNER_STAGE_NOT_IDLE, CYCLE_10_OWNER_STAGE_NOT_IDLE, CYCLE_11_OWNER_STAGE_NOT_IDLE, CYCLE_12_OWNER_STAGE_NOT_IDLE, CYCLE_13_OWNER_STAGE_NOT_IDLE, CYCLE_14_OWNER_STAGE_NOT_IDLE, CYCLE_15_OWNER_STAGE_NOT_IDLE, CYCLE_16_OWNER_STAGE_NOT_IDLE, CYCLE_17_OWNER_STAGE_NOT_IDLE, CYCLE_18_OWNER_STAGE_NOT_IDLE, CYCLE_19_OWNER_STAGE_NOT_IDLE, CYCLE_20_OWNER_STAGE_NOT_IDLE, CYCLE_21_OWNER_STAGE_NOT_IDLE, CYCLE_22_OWNER_STAGE_NOT_IDLE, CYCLE_23_OWNER_STAGE_NOT_IDLE, CYCLE_24_OWNER_STAGE_NOT_IDLE, CYCLE_25_OWNER_STAGE_NOT_IDLE, CYCLE_26_OWNER_STAGE_NOT_IDLE, CYCLE_27_OWNER_STAGE_NOT_IDLE, CYCLE_28_OWNER_STAGE_NOT_IDLE, CYCLE_29_OWNER_STAGE_NOT_IDLE, CYCLE_30_OWNER_STAGE_NOT_IDLE, CYCLE_31_OWNER_STAGE_NOT_IDLE, CYCLE_32_OWNER_STAGE_NOT_IDLE, CYCLE_33_OWNER_STAGE_NOT_IDLE, CYCLE_34_OWNER_STAGE_NOT_IDLE, CYCLE_35_OWNER_STAGE_NOT_IDLE, CYCLE_36_OWNER_STAGE_NOT_IDLE, CYCLE_37_OWNER_STAGE_NOT_IDLE, CYCLE_38_OWNER_STAGE_NOT_IDLE, CYCLE_39_OWNER_STAGE_NOT_IDLE, CYCLE_40_OWNER_STAGE_NOT_IDLE, CYCLE_41_OWNER_STAGE_NOT_IDLE, CYCLE_42_OWNER_STAGE_NOT_IDLE, CYCLE_43_OWNER_STAGE_NOT_IDLE, CYCLE_44_OWNER_STAGE_NOT_IDLE, CYCLE_45_OWNER_STAGE_NOT_IDLE, CYCLE_46_OWNER_STAGE_NOT_IDLE, CYCLE_47_OWNER_STAGE_NOT_IDLE, CYCLE_48_OWNER_STAGE_NOT_IDLE, CYCLE_49_OWNER_STAGE_NOT_IDLE, CYCLE_50_OWNER_STAGE_NOT_IDLE, CYCLE_51_OWNER_STAGE_NOT_IDLE, CYCLE_52_OWNER_STAGE_NOT_IDLE, CYCLE_53_OWNER_STAGE_NOT_IDLE, CYCLE_54_OWNER_STAGE_NOT_IDLE, CYCLE_55_OWNER_STAGE_NOT_IDLE, CYCLE_56_OWNER_STAGE_NOT_IDLE, CYCLE_57_OWNER_STAGE_NOT_IDLE, CYCLE_58_OWNER_STAGE_NOT_IDLE, CYCLE_59_OWNER_STAGE_NOT_IDLE, CYCLE_60_OWNER_STAGE_NOT_IDLE, CHECKPOINT_10_transport_NOT_IDLE_OR_UNAVAILABLE, CHECKPOINT_30_transport_NOT_IDLE_OR_UNAVAILABLE, CHECKPOINT_60_transport_NOT_IDLE_OR_UNAVAILABLE.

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
