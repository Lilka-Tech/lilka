# Laya Playground Specification

## Problem Statement

The local Laya checkpoint is usable through a sidecar, but testing requires hand-written JSON and a separately managed terminal process. The owner needs one private Lilka surface that explains runtime ownership, controls a Lilka-owned process, and builds valid System One requests without presenting Laya as a chat provider.

## Goals

- [ ] Provide a structured local playground for valid Laya System One requests.
- [ ] Expose runtime health and ownership, with safe start and stop controls.
- [ ] Keep the same loopback sidecar shared by the playground and Lilka agents.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Remote or multi-user access | The runtime and checkpoint are local to this installation. |
| Register Laya as an LM Studio chat provider | Laya is a closed-choice model, not a chat completion model. |
| Stop an externally started process | Lilka must not terminate a process it does not own. |
| Persist playground history | The user asked for direct testing, not a new data lifecycle. |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Surface location | Console > Integrations > Laya | This is an installation-level local integration, not a project behavior. | y |
| Runtime endpoint | `127.0.0.1:1235` | Matches the seeded backend and validated sidecar. | y |
| Process ownership | Stop only a child started by Lilka | Prevents killing an external terminal process. | y |
| Checkpoint discovery | Existing LM Studio checkpoint path | Reuses the already downloaded private artifact. | y |

**Open questions:** none - all resolved or logged above.

## User Stories

### P1: Inspect and control the runtime

**User Story**: As the installation owner, I want to see whether Laya is available and start or stop the Lilka-owned runtime so that I do not need a separate terminal for normal use.

**Acceptance Criteria**:

1. WHEN the playground opens THEN the system SHALL show health, endpoint, checkpoint path, and ownership as `lilka`, `external`, or `stopped`.
2. WHEN the runtime is stopped and the checkpoint exists THEN the system SHALL start one loopback sidecar and report ownership `lilka`.
3. IF a healthy external sidecar already occupies the endpoint THEN the system SHALL report ownership `external` and SHALL disable stop.
4. WHEN stop is requested for a Lilka-owned sidecar THEN the system SHALL terminate only that child and report `stopped`.
5. IF the checkpoint or Python runtime is missing THEN the system SHALL return an actionable error without spawning a process.

**Independent Test**: Open the Console page, observe the current external sidecar, and verify stop is unavailable; use an isolated port test to prove owned start and stop.

### P1: Submit structured decisions

**User Story**: As the installation owner, I want form fields for state, question, and candidates so that I can test Laya without constructing wire JSON manually.

**Acceptance Criteria**:

1. WHEN at least two candidates and all required fields are valid THEN the system SHALL send the canonical System One payload and show selected candidate, confidence, probabilities, duration, and raw JSON.
2. WHEN an example is selected THEN the system SHALL populate a complete valid form without sending it automatically.
3. IF candidate IDs are empty or duplicated THEN the system SHALL reject the form before inference with a field-level error.
4. IF the sidecar is unavailable or rejects the request THEN the system SHALL preserve the form and show the returned failure.
5. The system SHALL keep all playground requests on the loopback interface.

**Independent Test**: Load an example, submit it against the real sidecar, and compare the rendered result with the response JSON.

## Edge Cases

- IF fewer than two candidates exist THEN the system SHALL not send inference.
- IF the endpoint is occupied by a non-Laya service THEN the system SHALL report an unhealthy external endpoint and SHALL not replace it.
- WHEN the Lilka process exits THEN the system SHALL terminate its owned Laya child.
- IF start is requested twice concurrently THEN the system SHALL create at most one child process.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| LPLAY-01 | Runtime status | Execute | Implementing |
| LPLAY-02 | Owned start | Execute | Implementing |
| LPLAY-03 | Safe stop | Execute | Implementing |
| LPLAY-04 | Structured inference | Execute | Implementing |
| LPLAY-05 | Form validation | Execute | Implementing |
| LPLAY-06 | Loopback boundary | Execute | Implementing |

**Coverage:** 6 total, 6 mapped, 0 unmapped.

## Success Criteria

- [ ] The owner can start from an example and inspect a real decision without editing JSON.
- [ ] Runtime ownership is visible and an external process cannot be stopped through Lilka.
- [ ] The same `127.0.0.1:1235` sidecar remains usable by Lilka agents.
