# Configurable System 1 Loop Design

**Spec:** `.specs/features/configurable-system-one-loop/spec.md`
**Status:** Approved implementation design, 2026-09-23.

## Decision

Persist one versioned, provider-neutral decision graph on each Agent. Its nodes are typed questions (`choice`, `noul`, `score`), authorized Tool effects, and terminal outcomes. Directed, ordered edges state what happens after each answer. The diagram is the sole editor. Selecting a node opens its properties; connecting ports creates routes; each route shows its priority and condition. Creating a System 1 Agent copies the current Choice loop into this graph. Runtime reads the graph snapshot and has no separate hard-coded `next_action` authority.

## Alternatives considered

| Approach | Benefit | Cost | Decision |
| --- | --- | --- | --- |
| Versioned graph with one diagram editor | Every question and transition is visible and editable; the preset is ordinary data. | Requires graph validation and a dedicated runner. | **Recommended** |
| Ordered rules with a diagram projection | Simple forms. | User would edit two representations or the diagram would not control behavior. | Rejected after user chose diagram only. |
| Provider request JSON exposed directly | Maximum provider access. | Couples Agent domain to Jev, obscures authorization and Tool effects. | Rejected. |

## Architecture overview

```mermaid
flowchart LR
  UI[Agent decision diagram] --> DTO[Graph validation and persistence]
  DTO --> AG[Agent revision]
  AG --> RUN[Run graph snapshot]
  RUN --> EV[Question evaluator]
  EV --> PROV[Provider adapter]
  EV --> ROUTE[Ordered transition resolver]
  ROUTE --> RUN
  ROUTE --> TOOL[Authorized Tool executor]
  ROUTE --> END[Terminal result]
  RUN --> TRACE[Run journal and inspection]
```

The graph belongs to the Agent. The selected Engine provides question capabilities; it does not own the graph. A question is a request for a typed signal. A route is the policy that acts on that signal. Internal safety controls remain noneditable: permission checks, schema validation, confirmation, cancellation, duplicate-effect prevention, and finite budgets. Those controls are displayed in inspection so the user can distinguish a graph route from a rejected effect.

## Data contract

`DecisionGraphV1` has `version`, `revision`, `entryNodeId`, a bounded list of nodes, and a bounded list of edges. IDs are stable and unique. Question nodes contain a user-editable prompt and provider-neutral output definition. A Choice can draw options from static entries, the currently authorized Tool catalog, configured default responses, or prior successful results; dynamic sources are explicit graph properties. The preset maps candidate ID families to separate ports: authorized Tools, default responses, and prior results. Its schema-argument Choice and Tool success/error repeat are ordinary nodes and edges; removing an edge removes that route. A Noul yields a probability of true and configured threshold. A Score defines a finite legend and disjoint ranges. Tool nodes reference a permitted Tool and an argument source; terminal nodes reference a response/result or a blocked reason. Edges identify source port, target node, priority, and an optional error/abstain branch. Every graph has a finite run budget independent of its editable shape.

The current Score transport accepts a legend with 2–10 entries; graph validation enforces that limit before save. A suspended Tool checkpoint records its graph node ID alongside validated values and Tool call ID. Recovery resumes that Tool on the captured graph revision rather than re-entering the first question.

An evaluation batch captures one immutable state snapshot. Reachable sibling questions evaluate by node `order`, with incoming edge priority and stable edge ID breaking ties. Several Noul questions in that batch may match. Once those questions have been evaluated, their outgoing Tool and terminal routes run sequentially by edge priority, then stable edge ID. A terminal route stops the run and prevents later routes. Each effect is revalidated against current grants immediately before execution. Provider errors use an explicit graph error route; without one, the run fails visibly. A model that lacks a required enabled question capability makes the graph incompatible before the first provider call.

## UI

Place the Decision Flow editor under the Agent Runtime section. The canvas displays question, Tool, and terminal nodes with labeled ports and directed connections. A selected node opens its fields in a side inspector within the editor. The toolbar adds nodes and provides fit, zoom, validation, and preset reset with an explicit destructive confirmation. Connections can be created, redirected, reordered, or removed on the canvas; keyboard navigation and an accessible connection menu provide equivalent operations. The creation dialog previews the preset before creating a System 1 Agent and opens the editor afterward. Validation marks the exact node or connection and keeps the last valid persisted revision. Run inspection overlays the path taken, including question answer, selected route, effect, and rejection reason.

Use a bounded SVG/HTML canvas built with existing React primitives for the first implementation. The repository has no graph-editor dependency. If interaction or accessibility proves inadequate in browser acceptance, add a dedicated diagram library as an explicit design revision rather than silently changing the persisted graph model.

## Code reuse and integration

| Existing component | Use |
| --- | --- |
| `SystemOneEngineAdapter` / `SystemOneGraphRunner` | The adapter retains authorized Tool/provider operations behind a narrow port. The separate runner owns graph traversal, revision trace, ordered routes, and finite budgets. |
| `SystemOneSnapshotAdapter` | Build authorized dynamic Choice catalogs. |
| `SystemOneStateAdapter` | Compose trusted Agent instructions, user input, and Tool observations for every question. |
| `SystemOneChatAdapter` | Keep provider transport; expand codec to typed questions through a provider-neutral port. |
| `AgentEntity` / Agent DTO | Persist and validate graph, expose it to editor and run snapshot. |
| `AgentRuntimeInspector` / RunsTab | Show graph compatibility and actual question-to-effect trace. |
| `NewAgentDialog` | Seed preset only at Agent creation for a System 1 model. |

## Runtime boundaries

1. Agent creation or migration materializes a copy of the preset; later edits never merge with a new preset version automatically.
2. A run captures the graph revision before its first question. Changes while running affect only future runs.
3. The graph runner evaluates the entry node and follows matching edges. It never infers a missing edge or silently selects another Engine.
4. Every Tool effect uses existing live permission, argument, schema, and confirmation checks.
5. A provider adapter translates normalized Choice/Noul/Score requests and responses. The Agent graph never stores Jev wire keys.
6. The trace stores graph revision, question IDs, normalized answers, route IDs, and safe effect summaries.

## Risks & concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Hard-coded `next_action` and argument Choice are mixed with Tool execution. | `src/server/lilka/messages/outbound/adapters/system-one-engine.adapter.ts:110` | Editing a graph could leave hidden old behavior. | Extract graph runner, prove that deleting the preset edge changes requests, then remove the old selector. |
| Model capability currently means only `generative` or `choice`. | `src/server/lilka/models/domain/entities/model.entity.ts:22` | Score/Noul graphs cannot be validated accurately. | Introduce explicit question capabilities without encoding provider names in Agent data. |
| Wire codec only accepts Choice. | `src/server/lilka/messages/outbound/adapters/typesafe-choice.codec.ts:1` | Noul/Score answers could be misread. | Normalize through a typed adapter with strict bounds and malformed-answer tests. |
| Run inspection reports only Choice and a generative controller label. | `src/server/lilka/agents/application/services/agent-runtime-inspection.service.ts:9` | UI would misrepresent configured behavior. | Derive inspection from the saved graph and captured revision. |
| Shared checkout contains unrelated edits in chat and hooks. | `git status --short` on 2026-09-23 | Broad restores or staging could lose parallel work. | Stage exact owned paths and coordinate any edit to `generate-conversation-stream.use-case.ts`. |
| A freely connected graph can loop forever or repeat effects. | New graph runner | Runtime exhaustion or duplicate effects. | Validate bounds, capture snapshots, enforce step/provider budgets and effect fingerprints. |

## Validation strategy

Contract tests derive from each CSOL acceptance criterion. Integration tests cover creation, persistence, graph execution, malformed provider answers, grant revocation, resume, and legacy preset equivalence. Browser acceptance covers node editing, connection changes, save/reload, visual path inspection, and keyboard access. A discrimination sensor removes a configured edge in an isolated scratch and proves the tests detect an unexpected provider request or effect.
