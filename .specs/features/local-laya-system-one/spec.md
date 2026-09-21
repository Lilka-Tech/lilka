# Local Laya System One Specification

## Problem Statement

Laya was downloaded into LM Studio's model directory, but LM Studio does not recognize its custom decision-head format and cannot expose it through the OpenAI-compatible API. Lilka needs to run that local checkpoint through its native MLX runtime and expose it as a distinct System 1 engine with honest provenance.

## Goals

- [x] Run the downloaded `laya-mlx` checkpoint locally without a cloud credential.
- [x] Select Laya as a System 1 engine in Lilka and persist decisions with `laya` provenance.
- [x] Demonstrate one real decision from the local checkpoint through the Lilka runtime and UI.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Make LM Studio's built-in MLX engine understand Laya | LM Studio supports generative `mlx-lm` models, not Laya's custom decision head. |
| Multilingual or typed-decisions checkpoints | Only the already-downloaded English checkpoint is present. |
| Automatic sidecar installation in packaged releases | This local validation uses an isolated Python environment and explicit startup. |
| Claim parity with Jev on quality | The validation proves integration and behavior, not benchmark parity. |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Local endpoint | Bind only to `127.0.0.1:1235` | Avoid exposing the unauthenticated decision service to the network. | y |
| Checkpoint | Use `/Users/caleul/.lmstudio/models/aac6fef/laya-mlx` | This is the verified local artifact downloaded by the user. | y |
| Language | Validate the root checkpoint with an English state | The root checkpoint is documented as English-first; Portuguese validation needs the multilingual checkpoint. | y |
| Failure behavior | Return an explicit runtime failure and preserve existing System 2 fallback policy | Matches the existing cognitive-runtime contract. | y |
| Remaining implicit dimensions | Authentication, rate limiting, persistence, concurrency, and lifecycle are N/A for this loopback-only local smoke | The sidecar is local, stateless, single-user, and not a packaged service in this scope. | y |

**Open questions:** none - all resolved or logged above.

## User Stories

### P1: Run local typed decisions in Lilka

**User Story**: As a Lilka user, I want to select my downloaded Laya checkpoint as System 1 so that decisions run locally without a Jev credential.

**Why P1**: This is the requested usable vertical slice.

**Acceptance Criteria**:

1. WHEN the local Laya sidecar receives a valid System One request THEN the service SHALL return one typed answer per question with the selected choice and its probability distribution.
2. IF the sidecar receives malformed JSON or invalid questions THEN the service SHALL return HTTP `400` with a machine-readable error.
3. WHILE the sidecar is running the service SHALL bind only to loopback and expose a health response that identifies the loaded checkpoint.
4. WHEN Lilka bootstraps its decision catalog THEN the system SHALL expose `Laya (local MLX)` as backend `laya` without requiring an API key.
5. WHEN an agent routes a decision through Laya THEN Lilka SHALL call the configured loopback System One endpoint and persist the engine provider as `laya`.
6. IF the Laya endpoint is unavailable or exceeds the configured deadline THEN Lilka SHALL report a decision-engine failure and preserve the agent's configured fallback behavior.
7. WHEN the real local checkpoint returns a decision during a Lilka conversation THEN the execution journal and browser UI SHALL show observable decision activity from Laya without a Jev network request.

**Independent Test**: Start the sidecar, select Laya on an agent, send a prompt that produces a closed routing decision, and inspect the persisted journal plus browser activity.

## Edge Cases

- IF a request references an option that is not in the runtime-owned candidate set THEN Lilka SHALL reject that selection before materializing an effect.
- IF the endpoint is non-loopback and no credential is configured THEN Lilka SHALL refuse the configuration before making a network request.
- WHEN conditional speculative questions are returned THEN Lilka SHALL discard answers whose parent branch was not selected.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| LAYA-01 | P1 | Execute | Implemented |
| LAYA-02 | P1 | Execute | Implemented |
| LAYA-03 | P1 | Execute | Implemented |
| LAYA-04 | P1 | Execute | Implemented |
| LAYA-05 | P1 | Execute | Implemented |
| LAYA-06 | P1 | Execute | Implemented |
| LAYA-07 | P1 | Execute | Implemented |

**Coverage:** 7 total, 7 mapped to the inline execution plan, 0 unmapped.

## Success Criteria

- [x] A direct real-checkpoint decision completes with a typed answer and measured latency.
- [x] Focused unit tests and the real Lilka runtime validation pass with zero integration defects in the Laya path.
- [x] A browser-visible Lilka run contains Laya decision evidence and no TypeSafe request.
