# Lilka Benchmark Longitudinal Leaderboard History

- Generated: 2026-12-23T04:23:52.244Z
- Reports Scanned: `/Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/reports`
- Snapshots Discovered: 10 (62 harness-run rows)

## Benchmark Runs Overview

| Run ID | Timestamp (UTC) | Source | Total Runs | Harnesses | Best pass@1 | Best Task-Local |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| hard-bench-02 | 2026-12-22 16:57 | `combined-5-harnesses.json` | 30 | 5 | 66.7% | 83.3% |
| hard-bench-03 | 2026-12-22 18:19 | `combined-5-harnesses.json` | 30 | 5 | 66.7% | 83.3% |
| hard-bench-04 | 2026-12-22 19:05 | `combined-5-harnesses.json` | 30 | 5 | 66.7% | 83.3% |
| hard-bench-05 | 2026-12-22 20:37 | `pilot-results.json` | 12 | 2 | 66.7% | 66.7% |
| hard-bench-06 | 2026-12-22 21:54 | `combined-7-harnesses.json` | 42 | 7 | 66.7% | 83.3% |
| hard-bench-07 | 2026-12-23 01:05 | `combined-10-harnesses.json` | 60 | 10 | 66.7% | 83.3% |
| hard-bench-08 | 2026-12-23 02:31 | `pilot-results.json` | 42 | 7 | 66.7% | 83.3% |
| hard-bench-09 | 2026-12-23 03:14 | `pilot-results.json` | 42 | 7 | 66.7% | 83.3% |
| hard-bench-10 | 2026-12-23 03:50 | `pilot-results.json` | 42 | 7 | 66.7% | 83.3% |
| hard-bench-11 | 2026-12-23 04:23 | `pilot-results.json` | 42 | 7 | 66.7% | 83.3% |

## Longitudinal Harness Deltas (First → Latest)

| Harness | Span | Runs | pass@1 (First → Latest) | Δ pass@1 | Δ Inv. Viol. | Δ Tool Err | Δ Retries | Δ Mean USD | Δ Median ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| aider | hard-bench-07 → hard-bench-11 | 5 | 0.0% → 0.0% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| claude-code | hard-bench-02 → hard-bench-11 | 9 | 66.7% → 66.7% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| codex | hard-bench-02 → hard-bench-11 | 9 | 16.7% → 16.7% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| gemini-cli | hard-bench-07 → hard-bench-11 | 5 | 16.7% → 16.7% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| goose | hard-bench-07 → hard-bench-11 | 5 | 66.7% → 66.7% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| lilka-base | hard-bench-02 → hard-bench-07 | 5 | 16.7% → 16.7% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |
| lilka-base-hybrid | hard-bench-05 → hard-bench-07 | 3 | 66.7% → 33.3% | -33.3 pp | -8.3 pp | +3.4 pp | -8 | +$0.0141 | -213363 |
| lilka-meta | hard-bench-02 → hard-bench-11 | 9 | 0.0% → 16.7% | +16.7 pp | +66.7 pp | +7.7 pp | +0 | +$0.2138 | +200957 |
| lilka-meta-hybrid | hard-bench-05 → hard-bench-07 | 3 | 0.0% → 0.0% | +0.0 pp | +58.3 pp | +2.1 pp | +1 | +$0.0887 | +258405 |
| opencode | hard-bench-02 → hard-bench-11 | 9 | 33.3% → 33.3% | +0.0 pp | +0.0 pp | +0.0 pp | +0 | +$0.0000 | +0 |

## Per-Run Evolution Matrix

| Run ID | Harness | pass@1 | Task-Local | Invariant Viol. | Tool Error % | Retries | Rework Loops | Rework Eff. | Cross-Task Reuse | Mean USD | USD / Pass | Median ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| hard-bench-02 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-02 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-02 | lilka-base | 16.7% | 83.3% | 100.0% | 9.8% | 0 | 0 | N/A | N/A | $0.0876 | $0.5259 | 183507 |
| hard-bench-02 | lilka-meta | 0.0% | 33.3% | 0.0% | 6.3% | 0 | 0 | N/A | N/A | $0.0549 | N/A | 126307 |
| hard-bench-02 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-03 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-03 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-03 | lilka-base | 16.7% | 83.3% | 100.0% | 9.8% | 0 | 0 | N/A | N/A | $0.0876 | $0.5259 | 183507 |
| hard-bench-03 | lilka-meta | 16.7% | 50.0% | 58.3% | 9.5% | 0 | 0 | N/A | 0.0% | $0.1052 | $0.6312 | 374600 |
| hard-bench-03 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-04 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-04 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-04 | lilka-base | 16.7% | 83.3% | 100.0% | 9.8% | 0 | 0 | N/A | N/A | $0.0876 | $0.5259 | 183507 |
| hard-bench-04 | lilka-meta | 0.0% | 50.0% | 16.7% | 11.2% | 0 | 0 | N/A | 0.0% | $0.0881 | N/A | 401748 |
| hard-bench-04 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-05 | lilka-base-hybrid | 66.7% | 66.7% | 25.0% | 5.3% | 10 | 0 | N/A | N/A | $0.1059 | $0.1588 | 341024 |
| hard-bench-05 | lilka-meta-hybrid | 0.0% | 0.0% | 33.3% | 6.8% | 1 | 0 | N/A | 40.0% | $0.0623 | N/A | 41902 |
| hard-bench-06 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-06 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-06 | lilka-base | 16.7% | 83.3% | 100.0% | 9.8% | 0 | 0 | N/A | N/A | $0.0876 | $0.5259 | 183507 |
| hard-bench-06 | lilka-base-hybrid | 16.7% | 16.7% | 91.7% | 8.6% | 7 | 0 | N/A | N/A | $0.1207 | $0.7240 | 204566 |
| hard-bench-06 | lilka-meta | 0.0% | 50.0% | 16.7% | 11.2% | 0 | 0 | N/A | 0.0% | $0.0881 | N/A | 401748 |
| hard-bench-06 | lilka-meta-hybrid | 0.0% | 0.0% | 91.7% | 6.7% | 10 | 2 | 0.0% | 0.0% | $0.1217 | N/A | 357722 |
| hard-bench-06 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-07 | aider | 0.0% | 16.7% | 41.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1494 | N/A | 319062 |
| hard-bench-07 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-07 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-07 | gemini-cli | 16.7% | 16.7% | 50.0% | 0.0% | 1 | 0 | N/A | N/A | $0.0938 | $0.5630 | 68259 |
| hard-bench-07 | goose | 66.7% | 66.7% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.0877 | $0.1315 | 65802 |
| hard-bench-07 | lilka-base | 16.7% | 83.3% | 100.0% | 9.8% | 0 | 0 | N/A | N/A | $0.0876 | $0.5259 | 183507 |
| hard-bench-07 | lilka-base-hybrid | 33.3% | 50.0% | 16.7% | 8.8% | 2 | 0 | N/A | N/A | $0.1200 | $0.3600 | 127660 |
| hard-bench-07 | lilka-meta | 0.0% | 50.0% | 16.7% | 11.2% | 0 | 0 | N/A | 0.0% | $0.0881 | N/A | 401748 |
| hard-bench-07 | lilka-meta-hybrid | 0.0% | 0.0% | 91.7% | 8.8% | 2 | 0 | N/A | 0.0% | $0.1510 | N/A | 300307 |
| hard-bench-07 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-08 | aider | 0.0% | 16.7% | 41.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1494 | N/A | 319062 |
| hard-bench-08 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-08 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-08 | gemini-cli | 16.7% | 16.7% | 50.0% | 0.0% | 1 | 0 | N/A | N/A | $0.0938 | $0.5630 | 68259 |
| hard-bench-08 | goose | 66.7% | 66.7% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.0877 | $0.1315 | 65802 |
| hard-bench-08 | lilka-meta | 0.0% | 16.7% | 16.7% | 7.2% | 0 | 2 | 0.0% | 60.0% | $0.2538 | N/A | 483587 |
| hard-bench-08 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-09 | aider | 0.0% | 16.7% | 41.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1494 | N/A | 319062 |
| hard-bench-09 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-09 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-09 | gemini-cli | 16.7% | 16.7% | 50.0% | 0.0% | 1 | 0 | N/A | N/A | $0.0938 | $0.5630 | 68259 |
| hard-bench-09 | goose | 66.7% | 66.7% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.0877 | $0.1315 | 65802 |
| hard-bench-09 | lilka-meta | 33.3% | 33.3% | 33.3% | 9.5% | 0 | 1 | 100.0% | 100.0% | $0.1949 | $0.5846 | 121272 |
| hard-bench-09 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-10 | aider | 0.0% | 16.7% | 41.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1494 | N/A | 319062 |
| hard-bench-10 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-10 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-10 | gemini-cli | 16.7% | 16.7% | 50.0% | 0.0% | 1 | 0 | N/A | N/A | $0.0938 | $0.5630 | 68259 |
| hard-bench-10 | goose | 66.7% | 66.7% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.0877 | $0.1315 | 65802 |
| hard-bench-10 | lilka-meta | 0.0% | 66.7% | 0.0% | 14.3% | 5 | 1 | 0.0% | 0.0% | $0.2104 | N/A | 348057 |
| hard-bench-10 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |
| hard-bench-11 | aider | 0.0% | 16.7% | 41.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1494 | N/A | 319062 |
| hard-bench-11 | claude-code | 66.7% | 83.3% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.1122 | $0.1683 | 92708 |
| hard-bench-11 | codex | 16.7% | 66.7% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1011 | $0.6065 | 80396 |
| hard-bench-11 | gemini-cli | 16.7% | 16.7% | 50.0% | 0.0% | 1 | 0 | N/A | N/A | $0.0938 | $0.5630 | 68259 |
| hard-bench-11 | goose | 66.7% | 66.7% | 16.7% | 0.0% | 0 | 0 | N/A | N/A | $0.0877 | $0.1315 | 65802 |
| hard-bench-11 | lilka-meta | 16.7% | 16.7% | 66.7% | 13.9% | 0 | 1 | 0.0% | 25.0% | $0.2688 | $1.6125 | 327263 |
| hard-bench-11 | opencode | 33.3% | 83.3% | 58.3% | 0.0% | 0 | 0 | N/A | N/A | $0.1139 | $0.3418 | 66818 |

## Latest Multi-Model × Harness Pareto Frontier

| Model | Tier | Harness | Runs | pass@1 | Task-Local | Mean USD | USD / Pass | Pareto Optimal |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| gemini-3-flash-preview | workhorse | aider | 6 | 0.0% | 16.7% | $0.1494 | N/A | - |
| gemini-3-flash-preview | workhorse | claude-code | 6 | 66.7% | 83.3% | $0.1122 | $0.1683 | - |
| gemini-3-flash-preview | workhorse | codex | 6 | 16.7% | 66.7% | $0.1011 | $0.6065 | - |
| gemini-3-flash-preview | workhorse | gemini-cli | 6 | 16.7% | 16.7% | $0.0938 | $0.5630 | - |
| gemini-3-flash-preview | workhorse | goose | 6 | 66.7% | 66.7% | $0.0877 | $0.1315 | Mean + $/Pass |
| gemini-3-flash-preview | workhorse | lilka-base | 6 | 16.7% | 83.3% | $0.0876 | $0.5259 | Mean USD |
| gemini-3-flash-preview | workhorse | lilka-base-hybrid | 6 | 33.3% | 50.0% | $0.1200 | $0.3600 | - |
| gemini-3-flash-preview | workhorse | lilka-meta | 6 | 16.7% | 16.7% | $0.2688 | $1.6125 | - |
| gemini-3-flash-preview | workhorse | lilka-meta-hybrid | 6 | 0.0% | 0.0% | $0.1510 | N/A | - |
| gemini-3-flash-preview | workhorse | opencode | 6 | 33.3% | 83.3% | $0.1139 | $0.3418 | - |

### Pareto Thesis Uplift, Frontier Gap Closure & Parity

| Small Model (Tier) | Lilka Harness | Peer Ref | Harness Uplift Δ | Frontier Anchor | Frontier Gap Closure | Frontier Parity % | Cost Efficiency Ratio |
| --- | --- | --- | ---: | --- | ---: | ---: | ---: |
| gemini-3-flash-preview (workhorse) | lilka-meta (16.7%) | claude-code (66.7%) | -50.0 pp | N/A | N/A | N/A | N/A |

```mermaid
xychart-beta
    title "Model x Harness pass@1 (%) Ordered by Mean USD/Task"
    x-axis ["lilka-base $0.088", "goose $0.088", "gemini-cli $0.094", "codex $0.101", "claude-code $0.112", "opencode $0.114", "lilka-base-hybrid $0.120", "aider $0.149", "lilka-meta-hybrid $0.151", "lilka-meta $0.269"]
    y-axis "pass@1 (%)" 0 --> 100
    bar [16.7, 66.7, 16.7, 16.7, 66.7, 33.3, 33.3, 0, 0, 16.7]
    line [16.7, 66.7, 66.7, 66.7, 66.7, 66.7, 66.7, 66.7, 66.7, 66.7]
```
