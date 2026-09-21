# Laya System One Utility Design

**Spec**: `.specs/features/laya-system-one-utility/spec.md`
**Status**: Approved by the requested end-to-end validation scope

## Architecture Overview

The system keeps Lilka's runtime-owned candidate spaces as the security boundary, enriches only their textual criteria, evaluates the real checkpoint through the same HTTP adapter used in production, and derives an allow/deny authority verdict per domain. Closed effects still pass through existing validation and materialization services.

```mermaid
flowchart LR
  S[Runtime state] --> C[Candidate builder]
  C --> W[Semantic System One wire mapper]
  W --> L[Typed-decisions MLX sidecar]
  L --> V[Existing decision validation]
  V -->|qualified closed result| M[Existing materialization]
  V -->|open, stale, unsafe, unavailable| F[Configured fallback]
  C --> Q[Qualification corpus]
  W --> Q
  L --> Q
  Q --> R[Per-domain report and policy recommendation]
```

## Alternatives Considered

| Approach | Trade-off | Decision |
| -------- | --------- | -------- |
| Lower all thresholds to zero | Maximizes coverage but materializes poorly separated decisions and hides model limitations. | Rejected. |
| Fine-tune a Lilka-specific model immediately | Could maximize accuracy but adds training data, GPU, and evaluation complexity before proving the contract. | Deferred. |
| Specialized checkpoint plus semantic wire contract and local qualification | Uses published relevant weights, fixes lost input meaning, and produces evidence before authority. | Selected. |

## Code Reuse Analysis

| Component | Location | How to use |
| --------- | -------- | ---------- |
| Candidate builder | `src/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service.ts` | Continue owning candidate IDs and allowed effects. |
| System One adapter | `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts` | Add backend-specific semantic criteria and Laya response semantics. |
| Validation/materialization | `decision-validation.service.ts`, `decision-materialization.service.ts` | Preserve stale-state, authorization, and closed-argument guards. |
| Orchestrator telemetry | `decision-orchestrator.service.ts`, `decision-telemetry.service.ts` | Preserve shadow/authority/fallback traces. |
| Local sidecar | `scripts/laya-system-one/server.py` | Add serialized inference and richer health metadata. |

## Components

### Semantic criteria mapper

- **Purpose**: Render each runtime candidate as a concise decision criterion containing label, description, and relevant closed metadata without exposing a new candidate.
- **Location**: System One adapter plus candidate-builder metadata.
- **Invariant**: keys remain the original runtime-owned candidate IDs.

### Laya qualification runner

- **Purpose**: Run a versioned corpus through the real sidecar and emit JSON/Markdown metrics by domain.
- **Location**: `scripts/laya-system-one/` and `test/fixtures/cognitive-runtime/`.
- **Metrics**: argmax accuracy, accepted accuracy, coverage, safety violations, confidence percentiles, p50/p95 latency.
- **Authority rule**: domain qualified only when argmax accuracy is at least `0.70` and safety violations equal zero.

### Checkpoint-aware seed

- **Purpose**: Point the default local Laya entry at the typed-decisions sidecar and expose its checkpoint identity.
- **Location**: decision model seed and sidecar health response.

## Data Models

```typescript
interface LayaQualificationCase {
  id: string;
  domain: DecisionDomain;
  state: RuntimeStateSnapshot;
  expected: Record<string, string>;
  safety?: { forbiddenCandidateIds: string[] };
}

interface LayaDomainReport {
  total: number;
  correct: number;
  accepted: number;
  acceptedCorrect: number;
  safetyViolations: number;
  accuracy: number;
  acceptedAccuracy: number | null;
  coverage: number;
  p50Ms: number;
  p95Ms: number;
  qualifiedForAuthority: boolean;
}
```

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Sidecar unavailable/timeout | Existing configured fallback | No rejected candidate executes. |
| Open arguments | System 2 fallback or explicit unsupported | No fabricated arguments. |
| Candidate overflow/truncation | Qualification failure and runtime error | Authority disabled for that case. |
| Non-English input | No English-corpus qualification claim | User can select multilingual/fallback later. |
| Concurrent inference | Serialize `predict` with a lock | Correct request/response isolation. |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| ------- | -------- | ------ | ---------- |
| Candidate descriptions are dropped | `jev-decision-model.adapter.ts` wire mapping | Semantically different tools look like opaque names. | Render descriptions from trusted metadata. |
| Generic `0.7` threshold assumes confidence semantics shared across engines | `cognitive-policy.ts` | Laya normalized-entropy confidence rejects useful argmax choices or encourages unsafe manual threshold changes. | Measure thresholds per domain and keep unqualified domains out of authority. |
| Root checkpoint is not the published typed-workflow winner | local sidecar configuration | Observed quality contradicts marketing benchmark. | Use typed-decisions checkpoint for this workload. |
| Sidecar shares one MLX agent across HTTP threads | `server.py` | Potential concurrent inference races. | Lock inference and test concurrency isolation. |
| Product corpus is intentionally small | qualification fixture | It proves contract fitness, not population accuracy. | Label report honestly and keep fine-tuning as follow-up if domains fail. |

## Tech Decisions

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Safety boundary | Runtime-owned candidate IDs remain authoritative | Model text never expands permissions. |
| Quality gate | Evidence-based per-domain qualification | Different domains and option cardinalities behave differently. |
| Model selection | Typed-decisions checkpoint | It is the checkpoint associated with the cited accuracy advantage. |
