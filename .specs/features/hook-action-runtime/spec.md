# Hook + Action Runtime Specification

## Problem Statement

Lilka currently spreads lifecycle automation across System Behaviors, behavior-owned agents, project flags, cognitive execution strategies, dedicated context services, and partial lifecycle hooks. The overlap hides why work runs, couples capabilities to historical names such as System 1 and Memory Behavior, and prevents consistent User > Project > Agent resolution. This feature replaces that overlap with inspectable Hook + Action + Scope composition while keeping Agent, Engine, Tool, Run, Context, Project, and User as first-class domain primitives.

## Goals

- [ ] Replace lifecycle-oriented Behaviors and dedicated runtime flags with a small set of stable lifecycle hooks and reusable actions.
- [ ] Resolve hook configuration across User, Project, and Agent scopes with explicit override or compose semantics.
- [ ] Remove structural System 1/System 2 strategies and let topology emerge from normal Agents, Engines, Tools, hooks, and harness configuration.
- [ ] Run real memory, context, compression, tool, message, response, automation, and agent-delegation behavior through configured Hooks and Actions.
- [ ] Make every effective hook execution, condition, action, effect, failure decision, and scope provenance inspectable.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Replacing Agent, Engine, Tool, Run, Context, Project, or User with generic events | These concepts have independent lifecycle and domain meaning. |
| A general workflow scheduler or dependency graph | Deterministic ordered actions are sufficient; agencies remain the workflow primitive for multi-step workflows. |
| Arbitrary runtime code loaded inside the Lilka process | Shell/script actions execute through the existing controlled process boundary. |
| Remote push and deployment | The approved implementation scope is local code, tests, and local commits. |
| Importing prelaunch Behavior configuration | Lilka has not launched and has no users; old persisted settings need no executable compatibility contract. |

---

## Current-State Inventory and Disposition

| Current concept | Current responsibility | Disposition |
| --- | --- | --- |
| `SystemBehaviorSettingEntity` and `SystemBehaviorService` | Project-scoped registry for runtime routes, context automation, activity, and agency automations | Split by responsibility, migrate lifecycle automation to hooks/actions, move Engine/Tool policy to its owning primitive, then remove. |
| `BehaviorHookBindingEntity` | Project-only hooks grouped by `behaviorKey` | Migrate to scope-neutral Hook definitions with ordered Actions; remove `behaviorKey`. |
| `agent-controller` | Selects the execution controller | Remain Agent + ordered Engine configuration; not a hook. |
| `engine-denylist` | Blocks engines project-wide | Remain explicit Engine policy owned by Project/User configuration; not a lifecycle action. |
| `tool-routing` and progressive discovery | Selects/exposes permitted tools | Remain generic Agent harness and Tool capability behavior; remove System 1 coupling. |
| `reasoning-auxiliary`, `generation-auxiliary`, `coding-auxiliary` | Named model-backed operations | Become ordinary Tools and/or AgentActions; no Behavior domain. |
| `subagent-delegation`, `workflow-transition` | Agent/tool selection and agency transitions | Remain Tool/Agency lifecycle behavior; configuration uses ordinary Agents and Tools. |
| `memory-context`, `knowledge-context`, `context-filter` | Retrieve, rank, filter, and inject context | Become ordered retrieval/transform/context-patch Actions on context hooks. |
| `context-compression` | Conditional history compaction | Become a conditional transform or AgentAction on the context/model boundary. |
| `memory-write-tool` | Authors memory mutation arguments | Become an ordinary Tool/AgentAction used by post-turn memory composition. |
| `conversation-title`, `memory-extraction`, `self-improvement`, `chronicle` | Post-event agency automations | Become post-event AgentActions referencing normal Agents or Agencies where a multi-step workflow remains necessary. |
| `streaming-status` | Generates user-visible activity text | Become an observable reaction action; no Behavior-owned execution path. |
| `session-context` / `AGENTS.md` | Reads and caches project instructions | Become a file/context Action on a context hook with explicit cache/effect metadata. |
| `turn-enrichment` | Runs command/MCP context enrichment | Migrate directly to generic Actions. |
| `Project.useRtk` | Rewrites/filter shell output | Become a tool-lifecycle transform Action; remove the Project flag and adapter branches. |
| `Project.injectMemoryContext` | Enables memory injection | Become enabled state on the relevant retrieval/injection hook composition; remove the Project flag and adapter branches. |
| `executionStrategy`, `decisionMode`, `decisionModelId`, System 1 presets | Structural fast/deep branching | Migrate to normal Agent Engine entries and hook/tool composition; remove strategy branching and System 1-specific UI/domain names. |
| `runtimeProfile` and `runtimeBehaviorOverrides` | Agent overrides over project Behavior snapshots | Migrate to Agent-scoped hooks and direct Engine/Tool configuration; remove Behavior-shaped profiles/overrides. |
| `CognitivePolicy` routes | Per-operation engine routes and fallback | Preserve only capabilities that belong to Engine/Tool routing; represent lifecycle automation through hooks/actions and delete System 1 topology semantics. |

## Assumptions & Open Questions

Every ambiguity is resolved or recorded here.

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Stable lifecycle vocabulary | Design will derive the smallest event set from actual run, turn, context, model, tool, completion, error, and cancellation boundaries; current Codex-aligned names are migration inputs, not the target contract. | Hook names must describe stable lifecycle moments rather than features or providers. | y |
| Scope identity | User hooks belong to the active local User settings identity; Project hooks use `projectId`; Agent hooks use `agentId`. | Reuses persisted identities without inventing a fourth configuration owner. | y |
| Resolution mode | Each hook definition declares either `override` or `compose`; `override` selects the first matching definition at Agent > Project > User, while independent `compose` definitions still run User > Project > Agent. The enabled override executes at its scope position among the composed definitions. | A scoped replacement must not erase unrelated compositions for the same event. | y |
| Explicit disable in override mode | A higher-scope disabled definition prevents fallback in the override chain but leaves independent compositions active. | Users can disable an inherited strategy without disabling unrelated Hooks. | y |
| Agent Action prompt | The Hook selects an existing Agent and an editable prompt template with visible supported event variables; that Agent's configured Engine determines System 1 or System 2 behavior. | Preserves one Agent/Engine authority and makes the prompt inspectable. | y |
| Script Action authoring | The Hook selects a registered script with editable arguments, timeout, output limit, permission and redacted preview; inline code is excluded. | Keeps execution inside the controlled process boundary. | y |
| Failure policy | Every Action declares `continue`, `stop`, `retry`, or `fallback`; retry has finite attempts/backoff and fallback names an ordered alternative Action. | Lifecycle consequences cannot remain distributed across arbitrary try/catch blocks. | y |
| Action effects | Synchronous Actions return validated typed effects/patches; reaction Actions may return no effect but still produce an execution record. | Makes context/tool transformations auditable without forcing every external reaction to mutate runtime state. | y |
| Action types | Initial persisted kinds are `agent`, `command`, `script`, `tool`, `mcp`, `retrieval`, and `transform`; disabled is configuration state, not an Action kind. | Covers observed behavior without creating feature-specific action classes. | y |
| Agency support | `AgentAction` references one normal Agent. Existing genuinely multi-step agencies remain callable through the ordinary Tool boundary instead of creating `AgencyAction`. | Keeps Action vocabulary small and preserves Agency as an existing orchestration primitive. | y |
| Conditions | Conditions use a bounded declarative schema over event/run/context/tool metadata; arbitrary JavaScript is excluded. | Predictable evaluation is inspectable and safe to migrate. | y |
| Ordering | Actions use integer order plus stable ID tie-break; no before/after dependency scheduler is introduced. | Explicit order is sufficient and deterministic. | y |
| Existing installations | The application has not launched and has no users; preserving executable effects of old Behavior configuration is not a release requirement. New Hook configuration must persist and execute as configured. | Focuses verification on the new product behavior. | y |
| Progressive disclosure | Capability discovery remains a generic Agent harness mode usable by every Engine. | Existing code already models it through capability modes and discovery proxy tools rather than a System 1-only primitive. | y |
| Existing fast-engine capability | Jev and other fast engines are normal Engine adapters and may run the same agentic loop when their adapter supports tool calls; unsupported capabilities fail through normal Engine capability validation. | Model speed/class must not select a different Agent domain. | y |
| Data lifecycle | Hook execution records follow the existing execution-trace retention and project deletion lifecycle; configuration follows its owning User/Project/Agent. | Reuses established ownership and avoids an unrelated retention system. | y |
| Authorization | Action execution reuses existing Agent, Tool, MCP, shell, project membership, and permission checks; a hook never elevates authority. | Hook configuration must not bypass execution security. | y |

**Open questions:** none. If design finds a real behavior that cannot be represented without a new primitive, design stops with evidence and alternatives before that primitive is added.

---

## User Stories

### P1: Configure and resolve lifecycle behavior

**User Story**: As a Lilka user, I want lifecycle behavior expressed as scoped hooks and actions so that I can see, inherit, replace, compose, and disable what runs.

**Why P1**: This is the replacement domain and resolution contract.

**Acceptance Criteria**:

1. The system SHALL persist Hook configuration with lifecycle event, owner scope, resolution mode, enabled state, condition, deterministic order, and ordered Actions. (HAR-01)
2. WHEN an override Hook is resolved THEN the system SHALL select the first explicitly configured definition in Agent, Project, User order, treating an explicit disabled definition as a terminal no-op and absence as fallback. (HAR-02)
3. WHEN a compose Hook is resolved THEN the system SHALL return every enabled applicable definition in User, Project, Agent order and preserve explicit order plus stable ID order inside each scope. (HAR-03)
4. WHEN a condition evaluates false THEN the system SHALL skip the Action, record the evaluated condition and outcome, and continue without applying effects. (HAR-04)
5. WHEN no applicable Hook exists THEN the system SHALL continue the core lifecycle without implicit Action execution. (HAR-05)
6. WHEN a user disables an inherited strategy for one Agent THEN the system SHALL execute no lower-scope override for that Hook and SHALL show the Agent disable as the winning resolution. (HAR-06)
7. WHEN an event has both override and compose Hooks THEN the system SHALL resolve the override chain in Agent, Project, User precedence, execute every enabled applicable compose Hook, and place the winning enabled override at its scope position in User, Project, Agent execution order. (HAR-55)
8. WHEN a winning override is disabled THEN the system SHALL skip the override chain, execute applicable compose Hooks, and show the disabled override as the reason for suppressing only that chain. (HAR-56)

**Independent Test**: Persist User, Project, and Agent definitions for the same event and demonstrate override, composition, disabled override, deterministic order, and empty resolution from the resolver API and execution trace.

### P1: Execute reusable Actions with controlled effects

**User Story**: As a Lilka user, I want hooks to run normal agents and operational capabilities so that automation is not limited to prompts or historical Behaviors.

**Why P1**: Hooks are only useful if they cover the current real behavior without feature-specific branches.

**Acceptance Criteria**:

1. WHEN an `agent` Action runs THEN the system SHALL execute the referenced normal Agent using that Agent's configured Engines, Tools, hooks, and harness without System 1-specific branching. (HAR-07)
2. WHEN a `command` or `script` Action runs THEN the system SHALL execute through the existing controlled process boundary with project cwd, timeout, cancellation, captured output, and existing permission policy. (HAR-08)
3. WHEN a `tool` or `mcp` Action runs THEN the system SHALL execute through the existing authorized Tool/MCP boundary and SHALL not grant capabilities absent from the configured Agent/User/Project authority. (HAR-09)
4. WHEN a `retrieval` Action runs THEN the system SHALL return typed User-memory, Project-memory, Knowledge, or vector-search results with source identity and SHALL preserve User and Project memory separation. (HAR-10)
5. WHEN a `transform` Action runs THEN the system SHALL receive an immutable event/effect input and return a schema-validated patch without directly mutating runtime internals. (HAR-11)
6. WHEN the runtime applies an Action patch THEN the system SHALL validate that the patch is permitted at that lifecycle boundary and SHALL record before/after effect metadata without recording protected secret or memory content. (HAR-12)
7. WHEN an `agent` Action executes THEN the system SHALL resolve its saved prompt template from supported event variables and send the resulting prompt to the referenced Agent with that Agent's configured Engine plan. (HAR-57)

**Independent Test**: Run one Action of every persisted kind against a real turn fixture and verify authorization, typed result/effect, cancellation, and trace output.

### P1: Apply explicit failure policy

**User Story**: As a Lilka user, I want each Action's failure consequence to be explicit so that optional enrichment cannot accidentally stop a run and safety policy cannot silently continue.

**Why P1**: Failure behavior is currently distributed across callers.

**Acceptance Criteria**:

1. IF an Action with `continue` fails THEN the system SHALL record the failure and execute the next applicable Action. (HAR-13)
2. IF an Action with `stop` fails THEN the system SHALL stop the current lifecycle operation with the Action execution ID and stable failure code. (HAR-14)
3. IF an Action with `retry` fails THEN the system SHALL execute no more than the configured finite attempt count, honor cancellation between attempts, and record every attempt. (HAR-15)
4. IF an Action with `fallback` fails THEN the system SHALL execute the configured fallback chain once in declared order and SHALL reject cyclic fallback configuration before persistence. (HAR-16)
5. IF a pre/action Hook is cancelled THEN the system SHALL stop pending synchronous Actions and apply no unvalidated partial patch. (HAR-17)
6. IF an asynchronous reaction Action fails THEN the system SHALL preserve the completed run outcome and record the reaction failure separately. (HAR-18)

**Independent Test**: Exercise all four policies, cancellation, retry exhaustion, cycle rejection, and asynchronous post-run failure.

### P1: Run memory and context behavior through Hooks

**User Story**: As a Lilka user, I want memory and context built from visible actions so that retrieval, injection, extraction, persistence, and compression are independently configurable.

**Why P1**: Memory and context are central examples of hidden specialized behavior.

**Acceptance Criteria**:

1. WHEN context is prepared THEN the system SHALL execute configured context-producing and compression Actions through the applicable Hook in declared order, allowing a controlled script or a normal Agent with its configured Engine (including fast/System 1 or standard/System 2) to create or retrieve memory and compress context; the resulting validated effects SHALL appear in the model's assembled context. (HAR-19)
2. WHEN memory is retrieved THEN the system SHALL preserve User-memory and Project-memory as distinct sources and SHALL expose each result's scope in the execution trace. (HAR-20)
3. WHEN a completed turn matches memory extraction conditions THEN the system SHALL run configured extraction and persistence Actions and SHALL persist output only to the explicitly configured User or Project memory scope. (HAR-21)
4. WHEN context exceeds the configured compression condition THEN the system SHALL execute the configured compressor Action and apply its validated context patch; below the condition it SHALL record a condition skip. (HAR-22)
5. WHEN `AGENTS.md` session context is configured THEN the system SHALL load it through a file/context Action, preserve the existing side-chat inheritance rule, and record file identity plus cache decision without recording file content in telemetry. (HAR-23)
6. WHEN Project memory injection is configured THEN the system SHALL use the Project Hook composition as the execution authority without a runtime read of legacy `injectMemoryContext`. (HAR-24)

**Independent Test**: Run a real conversation through User and Project memory retrieval, context injection, threshold compression, `AGENTS.md` loading, post-turn extraction, and persisted memory reload.

### P1: Generalize the agent loop and tool lifecycle

**User Story**: As a Lilka user, I want every Agent and Engine to use the same lifecycle and tool capabilities so that fast and deep models differ only by configured capability.

**Why P1**: Removing System 1/System 2 as Agent topology is a central domain change.

**Acceptance Criteria**:

1. The system SHALL contain no persisted Agent execution strategy whose value encodes `system_1_first`, `system_2_first`, `system_1_only`, or `system_2_only`. (HAR-25)
2. The system SHALL contain no lifecycle Hook or Action type named for System 1 or System 2. (HAR-26)
3. WHEN an Agent run starts THEN the system SHALL use the Agent's normal ordered Engine configuration and capability validation regardless of whether the selected Engine is Jev, GPT, Claude, ACP, local, or another supported Engine. (HAR-27)
4. WHEN progressive tool, skill, or MCP mode is enabled THEN the system SHALL expose the generic discovery proxies and instructions for every compatible Engine without checking a System 1 strategy. (HAR-28)
5. WHEN a tool call occurs THEN the system SHALL run applicable pre-tool Actions before authorization/execution and post-tool Actions after result/error production, with validated input/result patches and one correlated trace. (HAR-29)
6. WHEN RTK output transformation is configured for a Project THEN the system SHALL apply it to shell output through the common tool Hook lifecycle without a runtime read of `Project.useRtk`. (HAR-30)
7. WHEN an Agent exposes another Agent as a Tool THEN the child SHALL run as a normal Agent with its own Engine, Tools, hooks, and harness while retaining parent/child trace correlation. (HAR-31)
8. WHEN message send, model response, interruption, error, or completion occurs THEN the system SHALL emit the corresponding stable lifecycle boundary once per operation and SHALL not dispatch historical Behavior-specific branches. (HAR-32)

**Independent Test**: Execute equivalent tool-using runs with a traditional model and a fast/local model, progressive discovery, RTK transform, child Agent Tool, interruption, and response completion.

### P1: Persist new configuration without dual authority

**User Story**: As a Lilka user, I want my new Hook configuration to reload with the same effective behavior and no hidden legacy authority.

**Why P1**: The prelaunch product needs one durable configuration authority; import of old Behavior data is outside the release contract.

**Acceptance Criteria**:

1. WHEN a Hook definition is saved and the application reloads THEN the system SHALL reconstruct its owner scope, event, Actions, conditions, order, enabled state, and resolution mode without reading legacy Behavior state. (HAR-33)
2. WHEN a newly configured Hook or Action is customized or disabled and the application reloads THEN the system SHALL preserve the configured values and effective enabled/disabled execution outcome. (HAR-34)
3. IF a new Hook Action references an unavailable Agent, Engine, Tool, MCP, or Project THEN the system SHALL report a non-secret configuration diagnostic and SHALL not silently select a different executable target. (HAR-35)
4. WHEN the Hook runtime executes THEN the system SHALL not read legacy Behavior tables/fields or expose obsolete Behavior APIs, services, branches, or UI controls. (HAR-36)
5. WHEN Project snapshot export/import or Agent copy/clone runs THEN the system SHALL preserve portable Hook scope, Actions, conditions, resolution mode, ordering, and external-reference requirements without local IDs. (HAR-37)

**Independent Test**: Save and reload new scoped Hook definitions, execute their effective Actions, reject unavailable references, export/import a Project snapshot into a second installation, and prove runtime execution does not query legacy configuration.

### P1: Configure and inspect the effective system in UI

**User Story**: As a Lilka user, I want Hooks and Actions configured where they are owned and an effective view that explains what will run.

**Why P1**: Transparency is a product requirement, not a debugging extra.

**Acceptance Criteria**:

1. WHEN editing an Agent in Workshop/Harness THEN the UI SHALL allow viewing and editing Agent-scoped Hooks, Actions, conditions, order, resolution mode, enabled state, failure policy, and referenced Agent/Tool/MCP/retrieval/command configuration. (HAR-38)
2. WHEN editing a Project THEN the UI SHALL expose Project-scoped Hooks and effective inherited User defaults without the legacy Behaviors page or dedicated memory, session-context, and RTK toggles. (HAR-39)
3. WHEN editing User settings THEN the UI SHALL expose User-scoped Hooks and keep User-memory configuration distinct from Project-memory configuration. (HAR-40)
4. WHEN viewing an effective Hook plan THEN the UI SHALL show lifecycle event, source scope, winning/merged resolution reason, evaluated condition, ordered Action, referenced executor, failure policy, and fallback choice. (HAR-41)
5. WHEN viewing a completed or active execution THEN the UI SHALL show Action status, timing, attempt, safe effect summary, Engine/Agent/Tool identity, and correlated run/tool IDs without exposing secrets or raw protected memory. (HAR-42)
6. IF configuration is invalid or references an unavailable capability THEN the UI SHALL block save with a field-level diagnostic and retain the user's unsaved input. (HAR-43)
7. WHEN configuring an `agent` Action THEN the UI SHALL select an existing Agent, edit its prompt template, show supported event variables, and preview the redacted resolved prompt. (HAR-58)
8. WHEN configuring a `script` Action THEN the UI SHALL select a registered script, edit arguments, timeout and output limit, and preview the authorized invocation without accepting inline executable code. (HAR-59)

**Independent Test**: Configure User, Project, and Agent hooks through the UI, reload persisted state, inspect effective provenance, disable an inherited hook, trigger real executions, and inspect traces at desktop breakpoints.

### P2: Preserve project automations as visible reactions

**User Story**: As a Lilka user, I want title generation, memory extraction, improvements, and chronicles to run as visible post-event reactions, while model use inside Hooks is recorded by the normal usage and audit system.

**Why P2**: These reactions and accounting records must remain observable after the core synchronous lifecycle is safe.

**Acceptance Criteria**:

1. WHEN a configured title, extraction, improvement, or chronicle reaction matches THEN the system SHALL execute its normal target as an observable reaction Action with source scope and trigger provenance; WHEN an Action invokes a model outside an ordinary chat THEN the system SHALL register its model usage and audit record with Hook, Action, and execution provenance in the existing usage/audit system. (HAR-44)
2. IF a reaction is configured asynchronous THEN the system SHALL persist dispatch identity before execution and SHALL deduplicate retry by Hook execution and Action identity. (HAR-45)
3. WHEN a scheduled automation fires THEN the system SHALL enter the same Hook resolution, condition, Action, failure-policy, and tracing pipeline as lifecycle-originated events. (HAR-46)

**Independent Test**: Trigger configured reactions manually and by schedule; execute a model-backed Hook outside ordinary chat, then verify its model usage and audit record before retrying a failed asynchronous dispatch without duplicate side effects.

---

## Edge Cases

- IF multiple definitions share the same explicit order THEN the system SHALL use stable persisted ID order and show the tie-break in the effective plan. (HAR-47)
- IF an Action returns a patch not allowed at its event boundary THEN the system SHALL reject the patch before mutation and apply the Action failure policy. (HAR-48)
- IF a referenced Agent recursively triggers the same Hook execution chain THEN the system SHALL stop at the configured finite recursion/delegation limit and record the cycle path. (HAR-49)
- IF configuration changes during an active run THEN the system SHALL finish that run with its captured immutable effective plan and use the new revision only for later runs. (HAR-50)
- IF two reaction workers claim the same persisted dispatch THEN the system SHALL permit one side-effect execution through an atomic claim. (HAR-51)
- IF an imported Project snapshot has an unavailable external reference THEN the system SHALL keep the Hook disabled with a visible binding requirement instead of selecting a fallback capability. (HAR-52)
- IF an Engine does not support a required tool or structured-result capability THEN the system SHALL fail capability validation or use its explicitly configured normal Engine fallback without changing Agent type. (HAR-53)
- WHEN a Project or Agent is deleted THEN the system SHALL remove its owned Hook configuration and retain or delete execution records according to existing trace retention rules. (HAR-54)

---

## Implicit-Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation & bounds | Bounded condition schema, finite retry/recursion limits, typed Action configuration, validated effects, and field-level UI errors are required by HAR-08, HAR-11, HAR-15, HAR-16, HAR-43, HAR-48, and HAR-49. |
| Failure / partial-failure states | Explicit failure policies and atomic patch application are required by HAR-13 through HAR-18 and HAR-48. |
| Idempotency / retry / duplicate handling | Stable configuration reload and claimed asynchronous dispatch are required by HAR-33, HAR-45, and HAR-51. |
| Auth boundaries & rate limits | Existing Agent/Tool/MCP/process authorization is mandatory under HAR-08 and HAR-09; rate limiting remains owned by those existing execution boundaries. |
| Concurrency / ordering | Stable scope/action order, immutable run plans, and atomic reaction claims are required by HAR-03, HAR-47, HAR-50, and HAR-51. |
| Data lifecycle / expiry | Hook configuration follows owner deletion and traces follow existing retention under HAR-54. |
| Observability | Effective-plan and execution provenance are required by HAR-04, HAR-12, HAR-20, HAR-41, and HAR-42. |
| External-dependency failure | Missing references produce configuration/import diagnostics or configured Action failure policy under HAR-35 and HAR-52. |
| State-transition integrity | Validated effects, finite fallback chains, immutable plan revision, and atomic async claims are required by HAR-12, HAR-16, HAR-48, HAR-50, and HAR-51. |

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| HAR-01 | Configure and resolve lifecycle behavior | T1-T2 | Complete |
| HAR-02 | Configure and resolve lifecycle behavior | T3 | Complete |
| HAR-03 | Configure and resolve lifecycle behavior | T3 | Complete |
| HAR-04 | Configure and resolve lifecycle behavior | T3 | Complete |
| HAR-05 | Configure and resolve lifecycle behavior | T3 | Complete |
| HAR-06 | Configure and resolve lifecycle behavior | T3 | Complete |
| HAR-07 | Execute reusable Actions | T1, T13 | Complete |
| HAR-08 | Execute reusable Actions | T1 | Complete |
| HAR-09 | Execute reusable Actions | T1 | Complete |
| HAR-10 | Execute reusable Actions | T1, T9 | Complete |
| HAR-11 | Execute reusable Actions | T1, T11 | Complete |
| HAR-12 | Execute reusable Actions | T4, T35, T38 | Complete |
| HAR-13 | Failure policy | T1 | Complete |
| HAR-14 | Failure policy | T1 | Complete |
| HAR-15 | Failure policy | T1 | Complete |
| HAR-16 | Failure policy | T1 | Complete |
| HAR-17 | Failure policy | T1 | Complete |
| HAR-18 | Failure policy | T4, T14 | Complete |
| HAR-19 | Memory and context | T9-T12, F6 | In Progress |
| HAR-20 | Memory and context | T3, T9 | Complete |
| HAR-21 | Memory and context | T12, T15 | Complete |
| HAR-22 | Memory and context | T11 | Complete |
| HAR-23 | Memory and context | T9-T10 | Complete |
| HAR-24 | Memory and context | T12, T24 | Complete |
| HAR-25 | Agent loop and tools | T20, T33-T39 | Complete |
| HAR-26 | Agent loop and tools | T1, T34-T39 | Complete |
| HAR-27 | Agent loop and tools | T8, T16-T18, T20, T35-T39 | Complete |
| HAR-28 | Agent loop and tools | T8, T20, T34-T39 | Complete |
| HAR-29 | Agent loop and tools | T5, T7, T18, T35-T39 | Complete |
| HAR-30 | Agent loop and tools | T7, T24 | Complete |
| HAR-31 | Agent loop and tools | T13, T18, T20, T34-T39 | Complete |
| HAR-32 | Agent loop and tools | T12, T16, T35-T39 | Complete |
| HAR-33 | New configuration persistence | T2, T21, T31 | In Progress |
| HAR-34 | New configuration persistence | T2, T21, T31, F7 | Complete; independent verification pending |
| HAR-35 | New configuration validation | T21, T25-T31 | In Progress |
| HAR-36 | Runtime authority | T12, T20, T22, T24, T33-T39 | Complete |
| HAR-37 | Snapshot portability | T22-T23, T33 | Complete |
| HAR-38 | UI and transparency | T25-T31 | Complete |
| HAR-39 | UI and transparency | T25-T31 | Complete |
| HAR-40 | UI and transparency | T25-T31 | Complete |
| HAR-41 | UI and transparency | T3, T25-T31 | Complete |
| HAR-42 | UI and transparency | T4, T16 | Complete |
| HAR-43 | UI and transparency | T25-T31 | Complete |
| HAR-44 | Post-event reactions | T15-T16, T24, F8 | In Progress |
| HAR-45 | Post-event reactions | T2, T14 | Complete |
| HAR-46 | Post-event reactions | T15-T16 | Complete |
| HAR-47 | Edge cases | T1-T3 | Complete |
| HAR-48 | Edge cases | T1, T11, T37 | Complete |
| HAR-49 | Edge cases | T1, T13, T18, T36 | Complete |
| HAR-50 | Edge cases | T2-T3, T16, T19 | Complete |
| HAR-51 | Edge cases | T2, T14 | Complete |
| HAR-52 | Edge cases | T15, T19, T21-T24 | Complete |
| HAR-53 | Edge cases | T8, T13, T17, T20, T33-T39 | Complete |
| HAR-54 | Edge cases | T2, T33 | Complete |
| HAR-55 | Configure and resolve lifecycle behavior | T49, T53, T31–T32 | Complete |
| HAR-56 | Configure and resolve lifecycle behavior | T49, T53, T31–T32 | Complete |
| HAR-57 | Execute reusable Actions | T50, T32 | Complete |
| HAR-58 | UI and transparency | T52–T53, T31–T32 | Complete |
| HAR-59 | UI and transparency | T51–T53, T31–T32 | Complete |

**Coverage:** 59 requirements retain their identifiers. The 2026-09-23 prelaunch decision revised HAR-19, HAR-24, HAR-30, HAR-33–36, HAR-44, and HAR-52. The revised outcomes require fresh implementation evidence and an independent Verifier; `coverage.md` marks the remaining partial rows.

## Success Criteria

- [ ] A user can inspect one effective plan and explain what runs before and after an Agent, where it came from, why it won, and how to disable or replace it.
- [ ] User, Project, and Agent scopes pass real persistence and runtime tests for override, composition, mixed mode, disabled override, and deterministic ordering.
- [ ] Memory retrieval/extraction, compression, `AGENTS.md`, RTK, progressive discovery, tool lifecycle, response lifecycle, and Agent-as-Tool run without legacy Behavior or System 1 branches.
- [ ] New Hook configuration survives reload without silent target substitution or runtime reads of removed fields/tables.
- [ ] Traditional, fast/local, ACP, and child-Agent execution use one Agent lifecycle with capability-based Engine behavior.
- [ ] Backend, API, snapshot portability, desktop UI, automated suites, real runtime smoke tests, and independent mutation verification pass.
