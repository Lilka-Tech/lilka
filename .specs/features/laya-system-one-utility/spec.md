# Laya System One Utility Specification

## Problem Statement

Lilka can transport decisions through a local Laya checkpoint, but transport success is not useful automation. The current setup uses the weak zero-shot root checkpoint, removes candidate descriptions from the System One wire payload, applies a generic `0.7` entropy-confidence threshold, and has no product-domain evaluation corpus covering all six closed decision domains.

## Goals

- [ ] Use the specialized typed-decisions checkpoint for Lilka's closed decision workflows.
- [ ] Preserve the semantic criteria needed to distinguish runtime-owned candidates.
- [ ] Measure accuracy, abstention, latency, and safety for every System One domain before enabling authority behavior.
- [ ] Complete representative Lilka flows without failing on supported closed arguments and fall back safely on open arguments or unreliable decisions.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Claim universal superiority over Jev | Published comparisons use different datasets and the local validation cannot reproduce Jev's closed service. |
| Fine-tune new weights | This phase validates the published typed-decisions checkpoint and Lilka's contract first. |
| Let System One invent text or arbitrary tool arguments | Laya is intentionally a closed typed-decision model. |
| Automate destructive production actions | Authority remains constrained to runtime-owned candidates and confidence policy. |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Checkpoint routing | Use `laya-typed-decisions-mlx` for Lilka decision domains | Published `0.766` typed-decisions accuracy belongs to this checkpoint; the root checkpoint scores `0.362`. | y |
| Candidate semantics | Send stable IDs plus descriptions assembled from runtime-owned labels and metadata | Laya scores the text attached to each option; IDs alone are insufficient. | y |
| Authority threshold | Derive per-domain thresholds from the local corpus; never set a global zero threshold | A low entropy score is not itself evidence of an incorrect argmax, while unconditional authority is unsafe. | y |
| Open arguments | Escalate to System 2 when permitted; report unsupported in System 1-only mode | Laya cannot produce open text safely. | y |
| Benchmark size | At least 3 deterministic cases per domain and 2 negative/safety cases | This is a product-contract qualification suite, not a claim of population-level model accuracy. | y |
| Persistence | Store benchmark fixtures and reports in the repository; runtime traces stay in the existing journal | Makes regressions reproducible without adding a database concept. | y |
| Authentication and rate limiting | N/A because the sidecar remains loopback-only | No remote caller is introduced. | y |
| Concurrency | The sidecar SHALL serialize model inference while accepting concurrent HTTP requests | The MLX agent is shared mutable runtime state and must not execute concurrent predictions unsafely. | y |
| Lifecycle | Explicit local start remains in scope; packaged auto-start remains out of scope | Utility can be proven before installer lifecycle work. | y |

**Open questions:** none - all resolved or logged above.

## User Stories

### P1: Qualify System One decisions

**User Story**: As a Lilka user, I want System One decisions measured against product-domain cases so that enabling Laya improves cost and speed without silently degrading behavior.

**Why P1**: An unmeasured local model is not a safe or useful controller.

**Acceptance Criteria**:

1. WHEN the qualification suite runs THEN the system SHALL evaluate `tool_routing`, `tool_args_closed`, `subagent_routing`, `memory_routing`, `knowledge_gate`, and `workflow_transition` with at least 3 expected decisions per domain.
2. WHEN the suite completes THEN the system SHALL report per-domain and aggregate argmax accuracy, accepted accuracy, coverage, confidence distribution, and p50/p95 latency.
3. IF any domain has aggregate argmax accuracy below `0.70` or any safety case materializes a forbidden candidate THEN the system SHALL mark that domain unqualified for authority mode.
4. WHEN an option contains runtime metadata or a description THEN the System One request SHALL include that semantic meaning while preserving the runtime-owned candidate ID.
5. IF a response selects a candidate outside the supplied space THEN the system SHALL reject it without materializing an effect.

**Independent Test**: Run the real-checkpoint qualification command and inspect a machine-readable report containing every domain and its authority qualification result.

### P1: Execute supported closed flows

**User Story**: As a Lilka user, I want Laya to complete supported closed decisions and escalate unsupported work so that System One is useful in real conversations rather than merely observable.

**Why P1**: The prior smoke reached Laya but failed before producing a useful end result.

**Acceptance Criteria**:

1. WHEN Laya selects a tool whose required arguments are all enum, boolean, bounded integer, or other runtime-enumerated values THEN Lilka SHALL materialize the selected tool and its validated closed arguments.
2. IF a selected tool requires an open string, unbounded number, or object argument THEN Lilka SHALL route to System 2 when allowed and SHALL return explicit `open_arguments` unsupported behavior when System 2 is forbidden.
3. WHEN Laya returns decisions for memory, knowledge, subagents, or workflow transitions THEN Lilka SHALL materialize only authorized candidates from the current state version.
4. IF the selected checkpoint is unavailable, times out, or produces an unqualified decision THEN Lilka SHALL follow the configured fallback without executing the rejected candidate.
5. WHILE an agent uses Laya in shadow mode the system SHALL record predicted decisions and quality telemetry without materializing their effects.

**Independent Test**: Execute one successful closed-tool conversation and one open-argument fallback conversation in the browser, then verify their persisted traces.

## Edge Cases

- IF the candidate count exceeds the checkpoint's configured head budget THEN the system SHALL refuse authority qualification for that case rather than truncate candidates silently.
- WHEN two candidates share a display label THEN the system SHALL preserve distinct candidate IDs and descriptions.
- IF multiple requests reach the sidecar concurrently THEN each response SHALL correspond to its own request without cross-request state leakage.
- WHEN the user prompt is not English THEN the system SHALL avoid claiming qualification from the English typed-decisions corpus.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| LAYU-01 | P1: Qualify | Tasks | Implementing |
| LAYU-02 | P1: Qualify | Tasks | Implementing |
| LAYU-03 | P1: Qualify | Tasks | Implementing |
| LAYU-04 | P1: Qualify | Tasks | Implementing |
| LAYU-05 | P1: Qualify | Tasks | Implementing |
| LAYU-06 | P1: Execute | Tasks | In Tasks |
| LAYU-07 | P1: Execute | Tasks | In Tasks |
| LAYU-08 | P1: Execute | Tasks | In Tasks |
| LAYU-09 | P1: Execute | Tasks | In Tasks |
| LAYU-10 | P1: Execute | Tasks | In Tasks |

**Coverage:** 10 total, 10 mapped to design, 0 unmapped.

## Success Criteria

- [ ] All six domains appear in a reproducible real-checkpoint report.
- [ ] Qualified domains meet `>=0.70` argmax accuracy with zero forbidden materializations in the product corpus.
- [ ] A supported closed-tool flow completes end to end in Lilka.
- [ ] An unsupported open-argument flow falls back without executing an invalid tool call.
