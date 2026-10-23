# Soak — análise descritiva

Estado do manifesto: `passed`; análise: `recorded-soak-and-oracles-consistent`.
Ciclos: 60/60; cleanup: `observed-zero-owned`.

| Métrica | n | Mediana primeiros 5 | Mediana últimos 5 | Delta | Inclinação/min | Máximo | Unidade |
|---|---:|---:|---:|---:|---:|---:|---|
| summedRssMiB | 60 | 1500.8438 | 1198.4531 | -302.3906 | -1.0199 | 1656.4375 | MiB |
| summedPhysicalFootprintMiB | 60 | 1395.1485 | 1806.2426 | 411.0941 | 4.1449 | 1827.2270 | MiB |
| streams.aggregate.usedBytes | 60 | 71408 | 107232 | 35824 | 192.2835 | 125000 | bytes |
| streams.aggregate.peakBytes | 60 | 139158 | 192750 | 53592 | 419.3398 | 192750 | bytes |
| streams.dialogue.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.dialogue.peakBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.channels.peakBytes | 60 | 0 | 832 | 832 | 11.5591 | 832 | bytes |
| streams.conversationLive.usedBytes | 60 | 71408 | 107232 | 35824 | 192.2835 | 125000 | bytes |
| streams.conversationLive.peakBytes | 60 | 71408 | 125000 | 53592 | 419.3398 | 125000 | bytes |
| streams.journal.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.journal.peakBytes | 60 | 6562 | 6892 | 330 | 4.5825 | 6892 | bytes |
| streams.replay.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.replay.peakBytes | 60 | 918 | 3274 | 2356 | 32.7767 | 3274 | bytes |
| streams.runRetention.usedBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| streams.runRetention.peakBytes | 60 | 65536 | 65536 | 0 | 0.0000 | 65536 | bytes |
| storage.logicalBytes | 60 | 289020 | 4326358 | 4037338 | 73469.7274 | 4470966 | bytes |
| storage.logicalRows | 60 | 208 | 3106 | 2898 | 52.7283 | 3210 | rows |
| dialogueStorage.logicalBytes | 60 | 0 | 0 | 0 | 0.0000 | 0 | bytes |
| dialogueStorage.logicalRows | 60 | 0 | 0 | 0 | 0.0000 | 0 | rows |
| cycleElapsedMs | 60 | 5942.6434 | 5811.2994 | -131.3440 | 13.4321 | 7174.2914 | ms |

Problemas registrados: nenhum nas verificações disponíveis; campos ausentes continuam indisponíveis.

Limitações:
- Descriptive observations of this workload/build only; no proof of absence/presence of a leak.
- Native/resource snapshots are collected in onCycle before editor/browser route teardown. Cycle-end offset is a proxy for their time, not an exact native sample timestamp; later residency/SQLite checks are separate observations.
- No p95/p99 or statistical production acceptance is inferred from cycle count or a single soak.
- Summed RSS/physical footprint is not exclusive physical RAM; identities, process churn, GC and caches can change sums.
- Polling misses intermediate peaks and exited processes. Stage peakBytes is a cumulative accounting high-water mark, not a per-cycle physical heap peak.
- Logical storage growth can be intentional durable retention; logical bytes/rows are not SQLite/WAL/index/filesystem size.
- Only fields actually recorded are analyzed. Missing metrics/cleanup are unavailable, never silently zero.
- Nonzero retained conversationLive/aggregate bytes may be intentional ring retention; journal/channels/replay/runRetention/dialogue require separate owner-idle evidence.
