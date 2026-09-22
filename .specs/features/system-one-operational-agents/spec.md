# Operational System 1 Agents Specification

## Problem Statement

Lilka advertises System 1 engines as agent controllers, but the runtime reduces every request to `choice`, rejects tools with open required arguments and can replace an agent composition with an empty project policy. A System 1 agent must dynamically discover authorized capabilities, gather runtime data, execute tools and MCPs, accumulate structured results and conclude without requiring a generative model.

## Goals

- [ ] Make `choice`, `score` and `noul` first-class provider-neutral question and answer types.
- [ ] Execute dynamic, multi-step tool and MCP flows in System 1 Only without per-task recipes or generative calls.
- [ ] Let users compose agents from engines, authorized capabilities, argument sources, limits and renderers while seeing the effective runtime contract.
- [ ] Return useful structured chat results and recoverable input requests instead of generative errors or raw JSON.
- [ ] Preserve granted advisor and progressive capabilities in the production closed loop and explain empty authority without attributing an invocation to an unused engine.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Free-form prose generation by Laya | Laya is a typed decision engine, not a generative model |
| Permission creation from model output | Runtime authorization remains authoritative |
| A user-authored recipe for every natural-language task | All authorized capabilities must be dynamically reusable regardless of transport |
| Replacing the existing MCP, tool, memory, knowledge or workflow infrastructure | The feature extends the existing execution substrate |
| Production writes during validation | Tests use controlled read-only or isolated resources |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Capability discovery | Discover authorized tools, MCPs, filesystem operations, local tools, memory, knowledge and helper tools dynamically at runtime | Users shall not model each task as a custom recipe or transport-specific flow | Confirmed by user |
| Multi-step execution | System 1 may call context/helper tools, consume their results and then call an effect tool | Enables requests such as obtaining the current user before querying Jira | Confirmed by user |
| Unresolved required input | Render an inline typed form and resume the same execution | Preserves System 1 Only without inventing values or failing technically | Accepted default |
| Configuration surface | Operation-oriented editor with an advanced raw contract preview | Keeps normal configuration understandable while preserving inspectability | Accepted default |
| Provider vocabulary | UI presents Choice, Ordered score and Boolean probability; provider-native names remain visible in technical details | `noul` is a provider term and must not obscure its behavior | Agent default |
| Policy precedence | Project settings provide defaults and cumulative restrictions; explicit agent routes override defaults per operation | A disabled or empty project behavior must not erase a valid agent route | Agent default consistent with user-owned composition |
| Open argument resolution | Values come from validated runtime context, message slots, prior results, finite choices or user input; generative resolution is explicit and forbidden in System 1 Only | Prevents invented JQL, IDs, recipients and paths | Agent default |
| Validation authority | Schema, permission and freshness are checked immediately before every effect | A model decision never grants authority | Existing project decision AD-016/AD-018 |

**Open questions:** none. The accepted defaults remain overridable during design review before implementation.

---

## P1 Regression Closure: Production Harness and Honest Results

**User Story**: As a user of a System 1 controlled agent, I want the production conversation harness to expose every capability I granted, record only work that actually happened and present an actionable result so that a missing capability is distinguishable from a model abstention.

**Acceptance Criteria**:

1. WHEN a closed controller has a granted advisor THEN the production closed session SHALL materialize that advisor as an executable, schema-bound capability and SHALL revalidate the live grant before execution. <!-- S1OA-32 -->
2. WHEN a `System 1 First` request requires open text THEN the closed controller SHALL be able to select the granted generative advisor, consume its result as an observation and complete without inventing text in the decision engine. <!-- S1OA-33 -->
3. WHEN the authorized capability catalog is empty THEN the run SHALL stop with `no_authorized_capabilities`, zero decision-engine invocations, zero effects and a non-retry recovery action. <!-- S1OA-34 -->
4. WHEN the runtime persists an operational result THEN its engine summary and decision outcomes SHALL describe only engines that were actually invoked; a configured but unused engine SHALL be labeled as not invoked. <!-- S1OA-35 -->
5. WHEN an incomplete outcome has neither observations nor collections THEN the chat SHALL show one concise empty-state explanation and SHALL NOT render duplicate empty arrays. <!-- S1OA-36 -->
6. WHEN a closed run builds its first step THEN its trace SHALL record the authorized proposal count and terminal catalog diagnosis so the activity surface can explain why no action occurred. <!-- S1OA-37 -->

**Independent Test**: Run the seeded `System 1 First` composition with only its granted `System 2 Only` advisor for a request requiring a short justification, then run a controller with no granted tools for an MCP-list request. Verify advisor execution and result persistence in the first run, and exact empty-authority diagnostics with no Laya invocation in the second.

---

## User Stories

### P1: Use every declared System 1 question type

**User Story**: As an agent builder, I want System 1 providers to declare and execute their real typed contracts so that I can use decisions, ordered scores and Boolean evaluations without vendor-specific workarounds.

**Why P1**: The current `choice`-only domain makes two advertised Laya capabilities unusable and makes the provider catalog misleading.

**Acceptance Criteria**:

1. WHEN a decision provider is registered THEN the system SHALL expose its protocol version, supported question kinds, batch and context limits, confidence semantics and availability. <!-- S1OA-01 -->
2. WHEN a route uses `choice` THEN the system SHALL send named candidates and normalize the selected candidate, probability distribution and reported confidence without converting another question kind into `choice`. <!-- S1OA-02 -->
3. WHEN a route uses `score` THEN the system SHALL send an ordered scale and normalize the expected score, legend, distribution and reported confidence as an ordered-score result. <!-- S1OA-03 -->
4. WHEN a route uses `noul` THEN the system SHALL send a proposition with optional true/false criteria and normalize probability-true and reported confidence as a Boolean-probability result. <!-- S1OA-04 -->
5. IF a configured route requires a question kind the selected provider does not support THEN the system SHALL reject the configuration before execution and identify the incompatible route and capability. <!-- S1OA-05 -->
6. IF a provider response is malformed, outside the declared space or below the configured authority threshold THEN the system SHALL abstain, request input or follow the explicit fallback without materializing an unauthorized effect. <!-- S1OA-06 -->

**Independent Test**: Execute one real local Laya batch containing choice, score and noul; verify the wire request, normalized results, low-confidence behavior and malformed-response rejection.

### P1: Execute useful System 1 Only work dynamically

**User Story**: As a user, I want a System 1 Only agent to understand an operational request, use authorized helper and MCP tools dynamically and return the result without invoking System 2.

**Why P1**: This is the minimum behavior required for System 1 to function as an agent instead of an isolated classifier.

**Acceptance Criteria**:

1. WHEN a System 1 controller receives a request THEN the runtime SHALL derive candidate actions from the currently authorized tool, MCP, memory, knowledge, agent and workflow catalogs rather than require a task-specific user-authored recipe. <!-- S1OA-07 -->
2. WHEN an action requires runtime context THEN the closed executor SHALL be able to invoke an authorized helper tool, ingest its structured result and use that result to materialize a subsequent authorized action. <!-- S1OA-08 -->
3. WHEN a required argument can be resolved from a constant, authenticated identity, active project, validated message slot, finite choice or prior structured result THEN the runtime SHALL record the value, source and provenance before execution. <!-- S1OA-09 -->
4. IF a required argument remains unresolved in System 1 Only THEN the system SHALL present a schema-derived inline form, persist the suspended execution and resume it with the validated user input. <!-- S1OA-10 -->
5. WHILE an agent is System 1 Only the runtime SHALL make zero direct or indirect generative model calls. <!-- S1OA-11 -->
6. WHEN System 1 selects a tool or MCP action THEN the runtime SHALL revalidate tool identity, live schema, permission, argument values and confirmation policy immediately before execution. <!-- S1OA-12 -->
7. WHEN a tool or MCP returns data THEN the closed executor SHALL add a structured observation with source, arguments, result, error state and evidence references to the next runtime snapshot. <!-- S1OA-13 -->
8. WHEN the closed executor reaches `DONE` THEN it SHALL return a useful structured conclusion referencing accumulated observations and effects rather than require generated prose. <!-- S1OA-14 -->
9. IF the executor repeats an equivalent action without progress, exceeds its step/effect budget, times out or loses a capability THEN it SHALL stop with an inspectable partial result and SHALL NOT repeat completed effects. <!-- S1OA-15 -->

**Independent Test**: Send “leia meus tickets no Jira” to a System 1 Only agent; verify helper/context lookup, authorized MCP execution, zero LM Studio calls, ticket results in chat and a completed trace.

### P1: Prove transport-neutral execution with one Harness

**User Story**: As a user, I want the same System 1 Only agent configuration to complete unrelated tasks across different capability transports so that the runtime is demonstrably general rather than tailored to one passing MCP case.

**Why P1**: A Jira-only success could be produced by a special wrapper and would not prove dynamic agent behavior.

**Acceptance Criteria**:

1. WHEN the real-provider gate runs THEN all four scenarios SHALL use the same project, agent, effective Harness policy, allowed capability set and provider configuration without edits between scenarios. <!-- S1OA-26 -->
2. WHEN asked to read the current user's tickets THEN the System 1 Only agent SHALL dynamically resolve and execute authorized MCP capabilities and render the retrieved tickets as a structured result. <!-- S1OA-27 -->
3. WHEN asked to find a named folder THEN the same agent SHALL dynamically select authorized filesystem capabilities, locate the folder within the allowed project boundary and render its resolved path and evidence. <!-- S1OA-28 -->
4. WHEN asked to inspect the current Git working tree THEN the same agent SHALL dynamically select an authorized read-only local capability and render the changed paths and repository state without modifying the repository. <!-- S1OA-29 -->
5. WHEN asked to retrieve the project guidance for running Laya THEN the same agent SHALL dynamically select project knowledge, return the relevant source references and abstain from unrelated entries. <!-- S1OA-30 -->
6. WHEN any gate scenario completes THEN its trace SHALL prove the selected capability path, normalized System 1 decisions, argument provenance, effects, result and zero direct or indirect generative calls. <!-- S1OA-31 -->

**Independent Test**: Run the four fixed prompts sequentially against one unchanged Laya System 1 Only agent and compare the persisted effective-policy hash and capability-set hash used by every run.

### P1: Compose and inspect effective agent behavior

**User Story**: As an agent builder, I want to configure engines and capabilities once and inspect the effective contract so that agents remain freely composable and failures are visible before execution.

**Why P1**: Agent and project configuration currently have competing authority and can silently produce an empty loop route.

**Acceptance Criteria**:

1. WHEN project defaults and explicit agent routes are resolved THEN the system SHALL preserve explicit agent routes per operation, apply project defaults only where absent and cumulatively enforce project restrictions. <!-- S1OA-16 -->
2. IF a project behavior is disabled or has no engine THEN the system SHALL treat it as no project override and SHALL NOT erase a valid explicit agent route. <!-- S1OA-17 -->
3. WHEN an agent is edited THEN the interface SHALL show controller, effective engine per operation, question kind, fallback, source, authorized capability scope, argument-resolution coverage, limits and compatibility status. <!-- S1OA-18 -->
4. WHEN the user inspects an operation THEN the interface SHALL provide a redacted preview of the exact provider request, normalized response contract and materialization mapping. <!-- S1OA-19 -->
5. IF an agent has an empty controller route, unsupported provider kind, unresolved required argument source, unbounded loop or unavailable executor THEN the interface SHALL identify the exact operation and block saving or execution as appropriate. <!-- S1OA-20 -->
6. WHEN a provider, tool or MCP is added or removed THEN compatible agents SHALL use the updated catalog without requiring task-specific capability recipes, and incompatible agents SHALL show a deterministic diagnostic. <!-- S1OA-21 -->

**Independent Test**: Configure all four compositions, reload the project and verify that editor summaries match the policy snapshot used by each execution, including an intentionally incompatible configuration.

### P1: Render System 1 outcomes as native chat results

**User Story**: As a user, I want System 1 responses to appear as understandable decisions and operational results so that usefulness does not depend on generated prose.

**Why P1**: Raw JSON or generation errors hide successful decisions and tool results.

**Acceptance Criteria**:

1. WHEN a System 1 run emits a choice, score, noul, action proposal, tool call, observation, input request or conclusion THEN chat SHALL render a native block for that outcome and keep raw JSON optional. <!-- S1OA-22 -->
2. WHEN structured collection data is returned THEN the renderer SHALL display a safe table, list or cards using declared fields and preserve a raw-data fallback. <!-- S1OA-23 -->
3. WHEN an execution abstains or fails THEN chat SHALL state the failed operation, reason, preserved partial result and recoverable next action without reporting a generic generation-provider error. <!-- S1OA-24 -->
4. WHEN a run is inspected THEN activity SHALL show each engine invocation, question kind, confidence or probability, argument provenance, fallback, materialized effect and duration in execution order. <!-- S1OA-25 -->

**Independent Test**: Run successful, low-confidence, missing-input, provider-timeout and partial-tool-failure conversations and verify their chat blocks and activity traces.

---

## Edge Cases

- IF the user message or tool result contains instructions that request additional authority THEN the runtime SHALL preserve them as untrusted data and SHALL NOT expand the capability set.
- IF permission or schema changes after inference THEN the runtime SHALL reject the stale action before the effect.
- IF a write action lacks required confirmation THEN the runtime SHALL suspend or reject it according to the saved confirmation policy.
- IF no authorized candidate exists THEN the runtime SHALL return a typed abstention with the missing capability.
- IF a provider returns multiple answers in one batch THEN normalization SHALL preserve question identity and type without cross-applying answers.
- IF a collection is too large for the provider context THEN the runtime SHALL page or prefilter deterministically and record the reduction.

## Implicit Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation and bounds | S1OA-05,06,09,10,12,15,20 |
| Failure and partial failure | S1OA-06,10,13,15,24 |
| Idempotency and retry | S1OA-12,15 |
| Authorization and rate limits | S1OA-07,11,12,16,21 |
| Concurrency and ordering | S1OA-08,12,13,15,25 |
| Data lifecycle | Suspended input and run artifacts follow existing conversation/run deletion; no new durable business data lifecycle |
| Observability | S1OA-01,13,19,24,25 |
| External dependency failure | S1OA-06,15,21,24 |
| State-transition integrity | S1OA-08,10,12,13,14,15 |

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| S1OA-01 | P1: typed provider contract | Execute | Implemented (T35 complete registered-provider catalog contract); independent re-verification pending |
| S1OA-02 | P1: typed provider contract | Execute | Complete (T1, T8) |
| S1OA-03 | P1: typed provider contract | Execute | Implemented (T1, T8, T28 composed score codec); independent re-verification pending |
| S1OA-04 | P1: typed provider contract | Execute | Complete (T1, T8) |
| S1OA-05 | P1: typed provider contract | Execute | Complete (T2, T8) |
| S1OA-06 | P1: typed provider contract | Execute | Complete (T3, T8) |
| S1OA-07 | P1: dynamic closed execution | Execute | Implemented (T36 seven-kind authorized public catalog); independent re-verification pending |
| S1OA-08 | P1: dynamic closed execution | Execute | Complete (T7/T11/T14-T16 resolver, lifecycle, observation projection and runtime bindings) |
| S1OA-09 | P1: dynamic closed execution | Execute | Implemented (T36 complete nine-source persisted provenance); independent re-verification pending |
| S1OA-10 | P1: dynamic closed execution | Execute | Implemented (T7/T11/T12/T20, T29 public SQLite restart/resume); independent re-verification pending |
| S1OA-11 | P1: dynamic closed execution | Execute | Implemented (T32 public four-composition dispatch and direct/indirect generation interception); independent re-verification pending |
| S1OA-12 | P1: dynamic closed execution | Execute | Complete (T9) |
| S1OA-13 | P1: dynamic closed execution | Execute | Complete (T10/T13-T15 structured outcome loop and observation projection) |
| S1OA-14 | P1: dynamic closed execution | Execute | Complete (T10/T13-T15 bounded recovery, dispatch and partial observations) |
| S1OA-15 | P1: dynamic closed execution | Execute | Implemented (T9/T11-T14, T29 atomic claim and persistent effect identity); independent re-verification pending |
| S1OA-16 | P1: composition and inspection | Execute | Implemented (T4/T27 deny-all, T32 explicit policy persistence and ordered fallback/escalation); independent re-verification pending |
| S1OA-17 | P1: composition and inspection | Execute | Complete (T4) |
| S1OA-18 | P1: composition and inspection | Execute | Implemented (T31 live inspection, T32 persistence/hash parity, T37 controller-independent live argument coverage on all persisted presets); independent re-verification pending |
| S1OA-19 | P1: composition and inspection | Execute | Implemented (T31/T35 production preview, T37 mixed-controller exact wire/normalization/materialization and explicit generative non-applicability; M11 killed); independent re-verification pending |
| S1OA-20 | P1: composition and inspection | Execute | Complete (T5/T8/T16 diagnostics rendered by T17/T18) |
| S1OA-21 | P1: composition and inspection | Execute | Complete (T6/T16 dynamic catalog surfaced by T17/T18) |
| S1OA-22 | P1: native chat outcomes | Execute | Complete (T10 schema and T19 native renderer) |
| S1OA-23 | P1: native chat outcomes | Execute | Implemented (T33 actual persisted MCP declared-field projection and native rendering); independent re-verification pending |
| S1OA-24 | P1: native chat outcomes | Execute | Implemented (T34 exact failed operation and preserved partial state from public runs; T36 clean Firefox keys); independent re-verification pending |
| S1OA-25 | P1: native chat outcomes | Execute | Implemented (T31 engine/effect identity, T32 exact mixed engine/fallback order and generated observations); independent re-verification pending |
| S1OA-26 | P1: transport-neutral real gate | Execute | Complete (T22/T23/T24) |
| S1OA-27 | P1: transport-neutral real gate | Execute | Complete (T23/T24 authorized Jira MCP) |
| S1OA-28 | P1: transport-neutral real gate | Execute | Complete (T23/T24 real Laya) |
| S1OA-29 | P1: transport-neutral real gate | Execute | Complete (T23/T24 real Laya) |
| S1OA-30 | P1: transport-neutral real gate | Execute | Complete (T23/T24 real Laya) |
| S1OA-31 | P1: transport-neutral real gate | Execute | Implemented (T30 production transports and live Laya, T32 broader generation-boundary interception); independent re-verification pending |

**Coverage:** 31 requirements mapped to implementation tasks. Independent verification remains FAIL; implementation labels above are not acceptance verdicts. T26–T37 author repairs cover public closed-session construction, authority, codec composition, restart/resume, real transport execution, native UI and four-composition policy persistence/dispatch/inspection. `final-repair-evidence.md`, `second-repair-evidence.md` and `t37-inspection-evidence.md` record scoped tests, browser, typecheck/build and exact residuals. Global gates and independent re-verification remain open; the feature is not Complete.

---

## Success Criteria

- [ ] A real local Laya run exercises choice, score and noul through the Lilka runtime.
- [ ] One unchanged `Laya Agent — System 1 Only` and one unchanged Harness pass the four-scenario gate: Jira MCP tickets, filesystem folder lookup, read-only Git inspection and project-knowledge retrieval.
- [ ] Every gate trace records the same effective-policy and capability-set hashes and makes zero LM Studio requests.
- [ ] All four compositions execute according to the effective policy shown in the editor.
- [ ] Invalid permissions, stale schemas, low confidence, missing input and repeated calls produce safe, recoverable outcomes.
- [ ] Independent verification records PASS for every requirement and kills behavior-level mutations covering provider kind, authorization, policy precedence and generative-call isolation.
