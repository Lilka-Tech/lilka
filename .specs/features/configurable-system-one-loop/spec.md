# Configurable System 1 Loop Specification

**Status:** Approved for local implementation, 2026-09-23.

## Problem Statement

A System 1 Agent currently receives a hard-coded `next_action` Choice, optional argument Choices, and a fixed repeat/terminate loop. Users cannot change which questions are asked, how answers connect to actions, or when the loop ends. The same behavior must become an editable preset, with Choice, Noul, and Score questions and explicit transitions configured in the Agent interface.

## Goals

- [ ] Creating an Agent with a System 1 model installs a visible, editable preset equivalent to today's behavior.
- [ ] The Agent builder can add, edit, reorder, disable, and delete Choice, Noul, and Score questions and connect outcomes to questions, Tools, or terminal steps.
- [ ] Saved configuration is the runtime authority for question order and transitions; a deleted preset rule does not run invisibly.
- [ ] The interface presents one diagram editor for questions, outcome connections, order, and inspection.
- [ ] Provider-specific request and response formats remain inside adapters.

## Out of Scope

| Feature | Reason |
| --- | --- |
| A new Agent class or a structural System 1/System 2 strategy | Agents already use ordered Engines. |
| Arbitrary JavaScript or arbitrary network effects in a rule | Effects must use existing authorized runtime capabilities. |
| Provider-specific Jev fields in Agent configuration | Agent configuration must be provider-neutral. |
| Replacing lifecycle Hook + Action configuration | Evaluators govern the decision loop; lifecycle automation keeps its own boundary. |

## Assumptions & Open Questions

| Decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Editor form | A diagram is the only flow editor; node details open in an inspector within it. | User chose the clearer single editor. | y |
| Flow freedom | Any question outcome can route to another question, an authorized Tool, or a terminal step. | User requested complete control. | y |
| Preset semantics | A saved copy of the current graph is created with the Agent; it is not reapplied after edits. | Deletion and experimentation must be real. | y |
| Multiple true Noul answers | Evaluate each configured question on the same state snapshot and process all matching routes in declared priority order, subject to effect and step budgets. | User confirmed nonexclusive signals and priority. | y |
| Conflicting terminal and continuing routes | A terminal transition stops the run after already completed effects; later routes do not run. | User confirmed termination interrupts later routes. | y |
| Invalid or dangling graph | Reject save and show the affected card and edge; preserve the last valid persisted graph. | Runtime must never guess a route. | n |
| Empty custom graph | Allow saving an empty graph but mark the Agent unexecutable with System 1 until an entry path exists. | User can delete everything without hidden preset restoration. | n |
| Existing Agents | Materialize the current preset for existing System 1 Agents before removing the hard-coded authority. | Preserves current behavior while making it editable. | n |
| UI editing scope | Agent-owned configuration; Engine capability data controls which question types are selectable. | Matches user request and existing Agent editor. | n |

**Open questions:** none. The defaults marked `n` are implementation recommendations to validate against the confirmed behavior; they do not change product behavior.

## User Stories

### P1: Create and edit the default loop

**User Story:** As an Agent builder, I want the current System 1 behavior as editable configuration so I can start from a working Agent and change its decisions.

**Acceptance Criteria:**

1. WHEN an Agent is created with a System 1 Engine THEN Lilka SHALL persist a graph whose entry Choice selects among the current authorized Tool catalog, configured default responses, prior successful Tool results, and blocked termination. (CSOL-01)
2. WHEN the preset runs without user edits THEN Lilka SHALL preserve the current Tool-selection, schema-derived finite argument Choice, validated user-input checkpoint, observation, repeat, and final-result behavior. (CSOL-02)
3. WHEN a user edits, disables, deletes, or reorders a preset question or transition and saves THEN Lilka SHALL execute the saved graph without reintroducing the removed behavior. (CSOL-03)
4. WHEN an existing System 1 Agent is loaded after migration THEN Lilka SHALL expose an editable persisted graph equivalent to its prior loop behavior. (CSOL-04)
5. IF a saved graph has no executable entry THEN Lilka SHALL show an unconfigured diagnostic and SHALL make zero System 1 provider calls for that run. (CSOL-05)

**Independent Test:** Create and run an Agent using the preset, remove the repeat edge, reload, and prove the next Tool observation does not trigger an implicit `next_action` request.

### P1: Author typed questions and outcomes

**User Story:** As an Agent builder, I want to define my own typed questions and connect their outcomes so I can experiment with the Agent's behavior.

**Acceptance Criteria:**

1. WHEN a user adds a Choice question THEN the editor SHALL let them define its prompt, stable option IDs, option descriptions, and one outgoing route per option. (CSOL-06)
2. WHEN a user adds a Noul question THEN the editor SHALL let them define its prompt, true-probability threshold, and routes for match and nonmatch. (CSOL-07)
3. WHEN a user adds a Score question THEN the editor SHALL let them define its prompt, numeric legend, and ordered, nonoverlapping score ranges with outgoing routes. (CSOL-08)
4. WHEN the user connects an outcome to a question, Tool step, or terminal step THEN the diagram SHALL save and display that connection and its execution priority. (CSOL-09)
5. WHEN several Noul questions match on one state snapshot THEN Lilka SHALL process their routes in configured priority order without forcing one winning question. (CSOL-10)
6. IF an Engine does not support a configured question kind THEN Lilka SHALL show a capability error before execution and SHALL not silently replace that question or Engine. (CSOL-11)

**Independent Test:** Build two Noul questions that both match and a Score branch, save and reload, then inspect the ordered questions, diagram, and observed transitions.

### P1: Execute configured effects safely

**User Story:** As an Agent builder, I want visible routes to authorized work and termination so outcomes affect the run predictably.

**Acceptance Criteria:**

1. WHEN a route targets a Tool THEN Lilka SHALL revalidate the current Tool permission, arguments, schema, and confirmation requirement before the effect. (CSOL-12)
2. WHEN a route targets another question THEN Lilka SHALL evaluate it against the declared current state, preserving the configured order and run step budget. (CSOL-13)
3. WHEN a route targets a terminal step THEN Lilka SHALL stop at that step and persist its configured result or blocked reason. (CSOL-14)
4. IF a graph contains a dangling edge, unsupported route, duplicate ID, overlapping Score range, or cycle without a bounded exit THEN Lilka SHALL reject the save with a field-specific diagnostic. (CSOL-15)
5. IF the provider response is malformed, abstains, times out, or fails THEN Lilka SHALL follow the explicitly configured error route or terminate with a recorded error when no such route exists. (CSOL-16)
6. WHILE a configured graph runs Lilka SHALL enforce authorization, cancellation, effect deduplication, and finite step and provider-call budgets. (CSOL-17)

**Independent Test:** Revoke a Tool grant after a decision, send a malformed response, and exercise a bounded loop; inspect zero unauthorized or duplicate effects.

### P1: Inspect and revise behavior

**User Story:** As an Agent builder, I want to see how the configured loop ran so I can compare experiments and revise rules.

**Acceptance Criteria:**

1. WHEN a configuration is saved and reopened THEN the diagram editor SHALL restore all question definitions, routes, order, disabled states, and preset provenance exactly. (CSOL-18)
2. WHEN a configured run executes THEN inspection SHALL show each question ID and kind, normalized answer, matched route, effect or termination, Engine identity, and safe error detail in execution order. (CSOL-19)
3. WHEN the user changes the graph while a run is active THEN that run SHALL continue on its captured graph revision and the next run SHALL use the saved revision. (CSOL-20)
4. WHEN the user selects a System 1 model during Agent creation THEN the UI SHALL preview the installed preset and lead to its editor after creation. (CSOL-21)

**Independent Test:** Save a custom graph, reload it, run it, edit during execution, and compare the captured revision with the next run.

## Edge Cases

- IF a Tool or Engine reference disappears after save THEN Lilka SHALL report a specific unavailable-reference diagnostic and SHALL not choose a substitute. (CSOL-22)
- IF a Noul probability or Choice confidence is outside the provider contract THEN Lilka SHALL reject the answer and follow the configured error route. (CSOL-23)
- WHEN a graph is copied to another project THEN Lilka SHALL retain portable questions and mark unavailable Tool references for repair before execution. (CSOL-24)

## Implicit Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Validation and bounds | CSOL-08, CSOL-15, CSOL-17, CSOL-23 |
| Failure and partial failure | CSOL-05, CSOL-11, CSOL-16, CSOL-22 |
| Retry and idempotency | CSOL-16, CSOL-17 |
| Authorization | CSOL-12, CSOL-17, CSOL-24 |
| Concurrency and ordering | CSOL-10, CSOL-13, CSOL-20 |
| Data lifecycle | CSOL-04, CSOL-18, CSOL-24 |
| Observability | CSOL-19, CSOL-22 |
| External dependency failure | CSOL-16, CSOL-23 |
| State transitions | CSOL-09, CSOL-13, CSOL-14, CSOL-15 |

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| CSOL-01 | Default loop | T2 | In progress |
| CSOL-02 | Default loop | T2 | In progress |
| CSOL-03 | Default loop | T2, T10 | Implemented; feature validation pending |
| CSOL-04 | Default loop | T8 | Implemented; migration/API integration verified, feature validation pending |
| CSOL-05 | Default loop | T5 | In progress |
| CSOL-06 | Typed questions | T1, T9 | Implemented; feature validation pending |
| CSOL-07 | Typed questions | T1, T9 | Implemented; feature validation pending |
| CSOL-08 | Typed questions | T1, T9 | Implemented; feature validation pending |
| CSOL-09 | Typed questions | T1, T9 | Implemented; feature validation pending |
| CSOL-10 | Typed questions | T4 | In progress |
| CSOL-11 | Typed questions | T3, T12 | Implemented; feature validation pending |
| CSOL-12 | Safe effects | T5 | In progress |
| CSOL-13 | Safe effects | T4 | In progress |
| CSOL-14 | Safe effects | T4 | In progress |
| CSOL-15 | Safe effects | T1, T14 follow-up | Implemented; Tool port save rejection verified, feature validation pending |
| CSOL-16 | Safe effects | T3 | In progress |
| CSOL-17 | Safe effects | T1 | In progress |
| CSOL-18 | Inspection | T10 | Implemented; feature validation pending |
| CSOL-19 | Inspection | T12 | Implemented; feature validation pending |
| CSOL-20 | Inspection | T12, T13 | Implemented; feature validation pending |
| CSOL-21 | Inspection | T11 | Implemented; feature validation pending |
| CSOL-22 | Edge cases | T12 | Implemented; feature validation pending |
| CSOL-23 | Edge cases | T1 | In progress |
| CSOL-24 | Edge cases | T14 follow-up | Implemented; cross-project copy and unavailable Tool inspection verified, feature validation pending |

**Coverage:** 24 total, 0 mapped to tasks, 24 pending.

## Success Criteria

- [ ] The unedited preset passes the existing System 1 behavior suite.
- [ ] A saved custom graph with Choice, Noul, Score, Tool and terminal routes runs and reloads through the UI.
- [ ] Removing the preset `next_action` route changes runtime behavior with no hidden fallback.
- [ ] A user can inspect the question-to-effect path for a completed run.
