# Lilka Pareto Frontier Thesis Report

- Generated: 2026-12-23T07:16:30.689Z
- Suite: `hard-stateful` (repeats `k=1`, total runs: 84)
- Active Tiers: `weak=gemini-3.5-flash-lite`, `workhorse=gemini-3-flash-preview`, `frontier=gemini-3.1-pro-preview`
- Budget: $8.7879 / $30.00 max total (per-cell cap: $12.00) — **WITHIN BUDGET**

## Model Tier × Harness Matrix

| Tier | Model | Harness | Runs | pass@1 | Wilson 95% CI | pass^1 | Local Pass | Inv. Viol. | Mean USD/Task | USD/Pass | Cache Hit | Median ms | Pareto |
| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| weak | `gemini-3.5-flash-lite` | `claude-code` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 33.3% | 16.7% | $0.0260 | N/A | 91.3% | 41980 | — |
| weak | `gemini-3.5-flash-lite` | `codex` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 16.7% | 50.0% | $0.0203 | N/A | 66.3% | 68197 | — |
| weak | `gemini-3.5-flash-lite` | `gemini-cli` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 50.0% | 25.0% | $0.0239 | N/A | 86.3% | 68334 | — |
| weak | `gemini-3.5-flash-lite` | `goose` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 50.0% | 25.0% | $0.0166 | N/A | 84.4% | 48483 | — |
| weak | `gemini-3.5-flash-lite` | `lilka-meta` | 6 | 16.7% | [3.0%, 56.4%] | 16.7% | 50.0% | 16.7% | $0.0822 | $0.4935 | 93.8% | 162740 | Task |
| weak | `gemini-3.5-flash-lite` | `opencode` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 50.0% | 8.3% | $0.0141 | N/A | 87.4% | 74611 | Task |
| workhorse | `gemini-3-flash-preview` | `claude-code` | 6 | 66.7% | [30.0%, 90.3%] | 66.7% | 83.3% | 16.7% | $0.1122 | $0.1683 | 79.2% | 92708 | — |
| workhorse | `gemini-3-flash-preview` | `codex` | 6 | 16.7% | [3.0%, 56.4%] | 16.7% | 66.7% | 58.3% | $0.1011 | $0.6065 | 75.9% | 80396 | — |
| workhorse | `gemini-3-flash-preview` | `gemini-cli` | 6 | 16.7% | [3.0%, 56.4%] | 16.7% | 16.7% | 50.0% | $0.0938 | $0.5630 | 79.1% | 68259 | — |
| workhorse | `gemini-3-flash-preview` | `goose` | 6 | 66.7% | [30.0%, 90.3%] | 66.7% | 66.7% | 16.7% | $0.0877 | $0.1315 | 72.1% | 65802 | Task+Pass |
| workhorse | `gemini-3-flash-preview` | `lilka-meta` | 6 | 33.3% | [9.7%, 70.0%] | 33.3% | 33.3% | 41.7% | $0.3081 | $0.9243 | 72.3% | 481077 | — |
| workhorse | `gemini-3-flash-preview` | `opencode` | 6 | 33.3% | [9.7%, 70.0%] | 33.3% | 83.3% | 58.3% | $0.1139 | $0.3418 | 84.4% | 66818 | — |
| frontier | `gemini-3.1-pro-preview` | `claude-code` | 6 | 100.0% | [61.0%, 100.0%] | 100.0% | 100.0% | 0.0% | $0.5512 | $0.5512 | 89.1% | 252925 | Task+Pass |
| frontier | `gemini-3.1-pro-preview` | `lilka-meta` | 6 | 0.0% | [0.0%, 39.0%] | 0.0% | 0.0% | 41.7% | $0.4037 | N/A | 77.2% | 250953 | — |

## Pareto Frontier (Maximize pass@1, Minimize USD/Pass)

Non-dominated set maximizing `pass@1` and minimizing `USD/Pass` (sorted ascending by cost):

| Rank | Tier | Model | Harness | pass@1 | Wilson 95% CI | Mean USD/Task | USD/Pass |
| ---: | --- | --- | --- | ---: | --- | ---: | ---: |
| 1 | workhorse | `gemini-3-flash-preview` | `goose` | 66.7% | [30.0%, 90.3%] | $0.0877 | $0.1315 |
| 2 | frontier | `gemini-3.1-pro-preview` | `claude-code` | 100.0% | [61.0%, 100.0%] | $0.5512 | $0.5512 |

Dominated configurations (12): `weak/claude-code`, `weak/codex`, `weak/gemini-cli`, `weak/goose`, `weak/lilka-meta`, `weak/opencode`, `workhorse/claude-code`, `workhorse/codex`, `workhorse/gemini-cli`, `workhorse/lilka-meta`, `workhorse/opencode`, `frontier/lilka-meta`.

## Thesis Pairwise Metrics (Uplift, Frontier Gap Closure, Parity & Cost Efficiency)

| Comparison | Peer Ref | Harness Uplift Δ | Frontier Gap Closure | Frontier Parity % | Cost Efficiency Ratio | USD/Pass Delta 95% Bootstrap CI |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| workhorse (lilka-meta) vs frontier (claude-code) | `claude-code` | -33.3 pp | -100.0% (regressed) | 33.3% | 0.60x | [-$0.2226, +$1.7677] |
| weak (lilka-meta) vs frontier (claude-code) | `claude-code` | +16.7 pp | 16.7% (closed) | 16.7% | 1.12x | [-$0.5311, +$0.3571] |

## Pareto Charts

```mermaid
xychart-beta
  title "Pareto Matrix — Pass Rate (%) ordered by Mean USD/Task"
  x-axis ["weak:opencode", "weak:goose", "weak:codex", "weak:gemini-cli", "weak:claude-code", "weak:lilka-meta", "workhorse:goose", "workhorse:gemini-cli", "workhorse:codex", "workhorse:claude-code", "workhorse:opencode", "workhorse:lilka-meta", "frontier:lilka-meta", "frontier:claude-code"]
  y-axis "Pass Rate (%)" 0 --> 100
  bar [0.0, 0.0, 0.0, 0.0, 0.0, 16.7, 66.7, 16.7, 16.7, 66.7, 33.3, 33.3, 0.0, 100.0]
  line [0.0, 0.0, 0.0, 0.0, 0.0, 16.7, 66.7, 16.7, 16.7, 66.7, 33.3, 33.3, 0.0, 100.0]
```

```mermaid
xychart-beta
  title "Mean Cost per Task (USD cents) by Tier and Harness"
  x-axis ["weak:opencode", "weak:goose", "weak:codex", "weak:gemini-cli", "weak:claude-code", "weak:lilka-meta", "workhorse:goose", "workhorse:gemini-cli", "workhorse:codex", "workhorse:claude-code", "workhorse:opencode", "workhorse:lilka-meta", "frontier:lilka-meta", "frontier:claude-code"]
  y-axis "Mean Cost (cents)" 0 --> 64
  bar [1.41, 1.66, 2.03, 2.39, 2.60, 8.22, 8.77, 9.38, 10.11, 11.22, 11.39, 30.81, 40.37, 55.12]
```

## Thesis Verdict

**Overall Verdict:** `PARTIALLY_PROVEN`

| Criterion | Status | Summary |
| --- | --- | --- |
| Same-Model Dominance | **PARTIAL** | 1/2 small/workhorse tiers met same-model dominance. |
| Pareto Frontier Win | **FAIL** | Smaller tier + Lilka did not yet hit >=85% Frontier score at <=50% USD/Pass or >=50% weak-tier gap closure. |
| Layer 2 Compounding | **PARTIAL** | Layer 2 compounding targets were not fully met across reuse, cost, and error trends. |

### Same-Model Dominance Evidence
- workhorse: lilka-meta pass@1=33.3% (pass^k=33.3%, invViol=41.7%) vs bestPeer=claude-code 66.7%
- weak: lilka-meta pass@1=16.7% (pass^k=16.7%, invViol=16.7%) vs bestPeer=claude-code 0.0%

### Pareto Frontier Win Evidence
- workhorse (lilka-meta) vs frontier (claude-code): frontierParity=33.3%, gapClosure=-100.0%, costEfficiency=0.60x, onParetoFrontier=false
- weak (lilka-meta) vs frontier (claude-code): frontierParity=16.7%, gapClosure=16.7%, costEfficiency=1.12x, onParetoFrontier=false

### Layer 2 Compounding Evidence
- Marginal cost early -> late: $0.2126 -> $0.3168 (delta +$0.1042)
- Error rate early -> late: 66.7% -> 100.0%
- Cross-Task Reuse Rate: 100.0% (target >= 70.0%)
- Non-meta baseline invariant violation early -> late: 9.1% -> 50.0%
