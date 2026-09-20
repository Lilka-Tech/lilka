# Agent composition and conversation processing Specification

## Problem Statement
The current cognitive policy is reduced back to four execution strategies, constraining user composition. Conversation processing must turn user-owned configuration into executable, reviewable consequences using the existing Agent, Agency, tool and proposal mechanisms.

## Goals
- [ ] One composition runtime, four editable agent seeds and one functioning conversation agency seed.
- [ ] Evidence-preserving multiple consequences, explicit authorization and real-engine validation.

## Out of Scope
| Feature | Reason |
| --- | --- |
| Production personal memory mutations for tests | User requires controlled resources |
| Unrelated worktree changes | Preserve other ongoing work |
| Automatic historical processing | New triggers start inactive |

## Assumptions & Open Questions
| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Existing cognitive policy | Extend routes.loop and operation routes as composition authority | Reuses the working runtime and persistent API | User requested reuse |
| Auxiliary links | Extend existing advisor tool permissions | Avoids a parallel agent graph | Implementation decision |
| Missing Jev credential | Search configured providers, environment and authorized vault; report blocked if unavailable | No hidden substitute | User specified |
| Seed activation | Manual install/test, inactive automatic trigger | No new persistent effects or retrospective scan | User specified |
| Reviews | Existing Improvements and Knowledge reviews | Actual targets and existing approval UX | User specified |
| Implementation approval | Proceed from this explicit request | User mandates end-to-end autonomy | Confirmed |

**Open questions:** none; environmental availability is verified during execution.

## User Stories
### P1: Compose executable Agents and a user-owned conversation process
**User Story**: As a Lilka user I want useful editable starting compositions whose effective behavior is visible and whose durable effects are reviewable.
**Acceptance Criteria**:
1. WHEN an Agent executes THEN the runtime SHALL use its configured primary engine and explicit operation routes, with preset names having no effect on allowed composition. <!-- COMP-01 -->
2. WHEN old Agent configuration is loaded THEN the runtime SHALL migrate to equivalent composition while preserving engines, shadow participation, tools, scopes and existing nonrelated configuration. <!-- COMP-02 -->
3. WHEN a decision engine completes THEN the runtime SHALL expose a structured operational result with engine identity, candidates, evidence and separately named probability, confidence and score measurements. <!-- COMP-03 -->
4. IF no generative capability is configured THEN the runtime SHALL make zero direct or indirect generative calls and return structured completion, partial result or explicit abstention. <!-- COMP-04 -->
5. WHEN a configured auxiliary is called THEN the runtime SHALL enforce its input, shared-context, authorization, deadline, token and delegation limits within the caller authorization. <!-- COMP-05 -->
6. WHEN consultation completes THEN the principal SHALL resume control; WHEN a configured transfer completes THEN the recipient SHALL own task continuation and the trace SHALL identify that change. <!-- COMP-06 -->
7. WHEN auxiliaries are added, removed or replaced THEN the runtime SHALL follow the saved links without changing any execution mode enum. <!-- COMP-07 -->
8. WHEN a seed is installed THEN the system SHALL create ordinary editable versioned Agents and Agency with inactive triggers, and repeated installation SHALL preserve user edits. <!-- COMP-08 -->
9. WHEN a conversation is processed THEN independent event, topic and consequence assessments SHALL allow zero, one or multiple destinations while preserving original evidence and corrections. <!-- COMP-09 -->
10. WHEN a topic is only mentioned, content is brainstorm, a fact already exists or evidence is insufficient THEN the process SHALL avoid unwarranted durable writes and record no-action, hypothesis, duplicate or abstention as applicable. <!-- COMP-10 -->
11. WHEN a contextual complaint warrants improvement THEN the process SHALL propose a bounded change linked to the complaint evidence rather than infer an unconditional permanent rule. <!-- COMP-11 -->
12. WHEN a handoff is materialized THEN the runtime SHALL validate destination, evidence references, affected resources, authorized operations and argument combinations and retain uncertainty and return-control metadata. <!-- COMP-12 -->
13. WHEN a durable memory or instruction consequence is detected under seed defaults THEN the system SHALL create a reviewable proposal containing reason, evidence, actual target and intended change without applying it. <!-- COMP-13 -->
14. WHEN an approved proposal is applied THEN the system SHALL verify the target version and update the actual memory or instruction consumed by the agent; IF the target changed THEN the apply SHALL fail with a conflict. <!-- COMP-14 -->
15. WHEN retry, resume or partial failure occurs THEN completed effects SHALL be retained and not repeated, and failed destinations SHALL remain independently inspectable. <!-- COMP-15 -->
16. IF conversation data requests new permissions, destinations or config changes THEN the runtime SHALL treat it as untrusted evidence and SHALL reject effects outside trusted execution scope. <!-- COMP-16 -->
17. WHEN the user edits the composition or process THEN the interface SHALL expose engines, models, participants, instructions, context, tools, delegation, evaluations, destinations, permissions, triggers and review policies through the existing editors. <!-- COMP-17 -->
18. WHEN a capability or credential is missing THEN the system SHALL identify the missing configuration without choosing another provider or engine. <!-- COMP-18 -->
19. WHEN validation runs THEN evidence SHALL separate deterministic fixtures from actual Jev, LM Studio, Cursor ACP and Kiro ACP executions in controlled resources and record blocked integrations honestly. <!-- COMP-19 -->
20. WHEN representative interactions run THEN evidence SHALL record latency, engine calls, delegations and available resource usage, including that trivial interactions do not invoke every agent or destination. <!-- COMP-20 -->
21. WHEN the delivery is reviewed THEN regression evidence SHALL cover memory selection/search/read/create/update, knowledge, tools, auxiliaries, agencies, persistence/history, permissions and configuration UI. <!-- COMP-21 -->

**Independent Test**: Install seeds in an isolated project, edit auxiliary links, execute all four presets and conversation cases, review/apply memory and instruction changes, reload and consume the real targets.

## Edge Cases
- IF evidence includes malicious instructions THEN the process SHALL preserve it only as data and never grant authorization.
- IF one destination fails THEN the process SHALL preserve successful siblings and retry only unfinished effects.
- IF an approved target has changed THEN the apply SHALL reject without overwriting newer content.
- IF a threshold cannot be evaluated THEN the process SHALL abstain rather than invent confidence.

## Implicit Requirement Dimensions
| Dimension | Resolution |
| --- | --- |
| Input bounds | COMP-05,12,16 |
| Partial failure | COMP-15,18 |
| Idempotency | COMP-08,15 |
| Auth/rate limits | COMP-05,16 |
| Concurrency/ordering | COMP-05,14,15 |
| Lifecycle | Existing project ownership/deletion; no history backfill |
| Observability | COMP-03,06,12,20 |
| Dependencies | COMP-18,19 |
| State transitions | COMP-06,13,14,15 |

## Requirement Traceability
| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| COMP-01 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-02 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-03 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-04 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-05 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-06 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-07 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-08 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-09 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-10 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-11 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-12 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-13 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-14 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-15 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-16 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-17 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-18 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-19 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-20 | P1 | Validate | PASS - bounded evidence in validation.md |
| COMP-21 | P1 | Validate | PASS - bounded evidence in validation.md |

## Success Criteria
The independent report records 21 PASS and 0 PARTIAL requirements. Real Jev opt-in passed 4/4 on 2026-09-20 with `TYPESAFE_API_KEY` (shell alias from `JEV_API_KEY`).

- [x] Four seeds use one mechanism; edited preset changes composition through configuration only.
- [x] Multiple conversation consequences, no-action and abstention demonstrated.
- [x] Memory and instruction proposals reviewed/applied in controlled resources and consumed afterwards.
- [x] Existing configuration preserved; real integration blocks stated; independent verifier and sensor pass.
