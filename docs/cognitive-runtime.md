# Configuring an Agent's Cognitive Runtime

An Agent keeps its identity, tools, permissions and history. **Project behaviors** in Harness define the effective cognitive policy at runtime: controller, context tools, cognitive runtime tools, engine denylist and route limits. Nothing is stored on the agent row (`cognitivePolicy` is always null in v0). The runtime still owns candidates, schemas, state, permissions, transitions, concurrency and execution. Engine output is a proposal that must pass current runtime validation.

Workshop **cognitive-runtime** custom tools document the same operations for cataloging; they execute only through behaviors during agent turns, not via direct tool invocation.

## Harness behaviors (v0)

Configure **Harness → Behaviors** for the project:

| Behavior | Operation |
| --- | --- |
| Agent controller | `loop` (generative model/ACP or closed decision engine) |
| Memory / Knowledge context | retrieval + `memory_selection` / `knowledge_selection` |
| Tool routing | `tool_selection` + `tool_arguments` |
| Reasoning / Generation / Coding tools | explicit auxiliary routes |
| Engine denylist | `deniedEngines` |
| Closed controller → **Open-work escalation: Generation** + enabled **Generation tool** | System 1 First (`escalateTo: generation` on loop and tool routes) |

Agent rows no longer store `cognitivePolicy`. `executionStrategy` on seeded demo agents is documentary; effective policy comes from project behaviors via `ProjectRuntimeContextPolicyService`.

Workshop **Cognitive runtime catalog** tools document operations; they are listed separately from Workbench HTTP/MCP/script tools and cannot be executed directly.

| Preset | Loop and behavior |
| --- | --- |
| System 2 Only | A generative engine controls the loop. Independent decision routes are omitted. |
| System 2 First | A generative engine controls the loop; configured decision engines perform the enabled closed selections. |
| System 1 First | A closed decision engine controls the loop. Explicit routes allow escalation to the configured generation engine for supported failure reasons. |
| System 1 Only | A closed decision engine controls the loop; no open generation route or generative fallback is installed. Open work returns an explicit unsupported result. |

Presets require compatible available engines. System 1 First needs a configured model for open escalation; an ACP alone cannot supply its auxiliary generation route. System 2 First with an ACP loop and independent action selectors is incompatible and is rejected.

Presets expand into ordinary editable policy. Their label does not control execution after customization. A custom closed Agent can, for example, have only a dedicated memory writer; that does not authorize general generation. Selecting **Legacy settings** sets the policy to null and restores interpretation of the original saved model/ACP, execution sequence, strategy, decision mode and decision policy.

A model-backed closed selector has an editable 30-second preset deadline. Native decision adapters retain their existing default, and explicit saved deadlines remain unchanged. Confidence is available only when the adapter reports it; the runtime never invents a score for a model.

## Operations and engines

| Operation | What it controls |
| --- | --- |
| `loop` | The closed or generative controller for the existing execution loop. |
| `reasoning`, `generation`, `coding` | Explicit auxiliary operations callable from the loop, each with its own configured engine. |
| `tool_selection` | Choice among currently authorized tools. |
| `tool_arguments` | Finite argument selection and explicitly authorized completion of open or mixed arguments. |
| `memory_selection` | Selection from authorized memory candidates already ordered by retrieval; selection preserves that order. |
| `memory_write` | Schema-constrained argument authoring for existing memory tools; storage and curation audit stay authoritative. |
| `knowledge_selection` | Selection of retrieved, bound Knowledge chunks with citations; selection preserves retrieval order. |
| `context_selection` | An optional second selection stage over memory/Knowledge context; mandatory instructions, permissions and history are never candidates. |
| `subagent_selection` | Selection of authorized children, number, parallel/sequence plan and direction within runtime bounds. |
| `workflow_transition` | Selection at a real Agency handoff/completion boundary using current legal transitions. |

A generative loop engine generates its own control messages and ordinary response. Separate reasoning/generation/coding routes are explicit operations, not automatic task classification or an obligatory rewrite of every answer. Configuring a coding engine therefore does not silently redirect the whole conversation to it.

Engine references are `{ "kind": "model" | "decision" | "acp", "id": "existing UUID" }`. They reuse the current model/provider, decision-model and ACP configuration. Credentials stay in those configurations; policies do not copy them. The `agentRouter.cognitiveEngines` API lists names, capabilities and known unavailability.

| Adapter | Capabilities advertised by this integration |
| --- | --- |
| Existing compatible model adapter | Generation, reasoning, coding, selection, ranking and runtime-validated structured output; tool calling and image input follow the saved model capabilities. |
| Decision adapter | Selection and structured decisions; confidence and speculative fan-out only when supported by that adapter. |
| ACP | Generation/reasoning/coding through its external loop. This integration can invoke it as the generative `loop`, not as an independently controlled internal selection or auxiliary operation. |

The GitHub Copilot subscription integration currently runs through its legacy agent SDK, not the LanguageModel protocol. Its catalog entries report `provider_requires_external_loop`; the Client shows a localized explanation and these models are unavailable to explicit policy routes; choose Legacy settings to retain that integration. Catalog, model selection and generation reject the incompatible transport before a provider request. This does not affect ordinary compatible model providers.

Capability describes an available protocol, not model quality. Invalid model JSON or decisions still fail validation. A backend without speculative fan-out executes the equivalent selected work sequentially. Vision is exposed from model metadata; this change does not claim a new vision pipeline or validated vision model.

When any ACP is configured in a generative loop, Lilka can select memory, Knowledge and optional context before the external session. Independent reasoning, generation, coding, memory-writing and action-selection routes cannot be invoked inside that external loop and are rejected. Mixed ACP/model presets preserve the loop engine order and omit those auxiliary routes. Disabling memory writes removes Lilka memory-write tools from ACP grants and rejects later write attempts before effects; permitted reads remain available. This boundary governs Lilka-managed tools, not unrelated third-party MCP servers or an ACP product’s private storage. ACP-backed child execution is currently explicitly unsupported. After an ACP prompt has been committed to the external session, failure cannot retry or switch engines automatically: effects may already exist even before output arrives.

## Custom policy example

This example uses a generative controller, a different model for coding and Knowledge selection, and no implicit fallback. Replace all example IDs with engines returned by the catalog. It intentionally does not match a preset.

```json
{
  "version": 1,
  "controller": "generative",
  "routes": {
    "loop": {
      "engines": [{ "kind": "model", "id": "10000000-0000-4000-8000-000000000001" }],
      "timeoutMs": 120000,
      "fallbackOn": []
    },
    "coding": {
      "engines": [{ "kind": "model", "id": "10000000-0000-4000-8000-000000000002" }],
      "timeoutMs": 120000,
      "fallbackOn": []
    },
    "knowledge_selection": {
      "engines": [{ "kind": "model", "id": "10000000-0000-4000-8000-000000000002" }],
      "timeoutMs": 30000,
      "fallbackOn": []
    }
  },
  "deniedEngines": [],
  "memory": {
    "retrieval": true,
    "scopes": ["user", "project"],
    "selectionFallback": "retrieval_order",
    "writeMode": "disabled",
    "maxResults": 6
  },
  "knowledge": { "retrieval": true, "selectionFallback": "error" },
  "children": { "namedPolicy": "own", "dynamicPolicy": "inherit_snapshot" }
}
```

Within a route, engines are tried in order only for enabled `fallbackOn` reasons: `error`, `timeout`, `low_confidence`, `invalid_decision`, `stale` or `unsupported`. An empty list permits no fallback. Cancellation never falls back. Loop retry/fallback also stops after observable text, reasoning, tools or child progress; switching engines cannot replay effects already exposed. The runtime limits retries and validates current permissions, candidates and schemas again before applying effects.

Cross-operation escalation additionally requires `escalateTo` naming a configured `reasoning`, `generation` or `coding` route. The mere presence of a generation engine never authorizes escalation. Escalation cycles are invalid. Missing required operations return `COGNITIVE_OPERATION_UNSUPPORTED`; `onUnsupported: skip` cannot manufacture a required tool result, argument, transition or answer.

Memory and Knowledge selectors have their own explicit `selectionFallback`: `retrieval_order` retains the authorized retrieval order within the existing context budget, `skip` injects none, and `error` stops. They cannot escalate to open generation. Retrieval disabled means no automatic candidate retrieval/injection. Scope and source binding filters apply before candidate selection.

## Memory, children and auxiliary behavior

Memory writes use the existing memory tools, permissions and curation lifecycle. With `memory.writeMode: tools` (the default), omitting a `memory_write` route keeps the controller’s normal tool argument authoring: a generative loop can author arguments itself, and fully closed arguments can execute without a writer. A dedicated writer is used only when its route is configured. An explicit `memory_write` route with `engines: []` rejects open argument authoring, while fully closed arguments still need no writer. In the editor, selecting **Use loop and tool argument flow** removes that route and restores the ordinary flow; it does not save an empty route. Set `memory.writeMode: disabled` to disable managed memory writes; an absent dedicated route alone does not disable them. Enabling a writer does not grant a write tool or bypass the configured trigger requirement. The writer must preserve selected closed arguments and original evidence IDs. Its JSON and schema are validated within the attempt, so invalid output can use an explicitly enabled invalid_decision fallback before any write. The result and fresh authorization are checked again before execution; a failed persistence operation never replays inference or writes. The operational backend supports page replacement; semantic consolidation can preserve retrieved facts in a replacement page. Its separate provider-owned LLM consolidation operation is not silently invoked.

Version 1 fixes the rules to `namedPolicy: own` and `dynamicPolicy: inherit_snapshot`; these are inspectable rules, not interchangeable options. Saved named children execute their own policy, including null-policy children that retain their own legacy strategy and model fallback. Their actual model attempts are attributed to the child in telemetry. Dynamic children receive a frozen, observable parent-policy snapshot. Parent denies remain restrictions on descendants. Runtime limits still bound count, depth, concurrency, uniqueness and legal child targets. A fully closed delegation offers only compatible closed children and the exact current runtime mission. Open missions require an authorized generative path; closed-only plans cannot invent them. A successfully completed child without authored text returns deterministic JSON containing its actual correlated tool results. The parent receives those values and can use them in its next decision without an additional model call.

For explicit policies, automatic generated status/summary and model-based conversation compression are disabled. Status remains deterministic and manual compaction preserves context through the existing deterministic checkpoint path. The optional manual focus instruction applies only to model-generated summaries; deterministic checkpoints preserve history without applying that instruction, as the focus panel explains. This prevents global auxiliary model preferences from becoming hidden policy routes. Legacy Agents keep their original behavior. Separately configured behavior Agencies remain visible, independent Tasks and follow their own Agent policies.

## Persistence and compatibility

Project **system behaviors** are the source of truth for effective policy in v0 (`202609201200-cognitive-policy-v0-project-behaviors` clears per-agent `cognitivePolicy`). Snapshots and portable exports carry behavior prompts, not agent cognitive JSON. When project behaviors are disabled, the runtime still resolves legacy fields (`executionStrategy`, model/ACP, decision model/mode) through `resolveCognitivePolicy`.

Portable exports carry typed references and requirements, never credentials. Import/reconciliation requires explicit bindings for unavailable decision engines. Two engines using the same backend remain distinct; a backend label is not an identity match. The Harness UI exposes missing requirements and explicit local mappings. Deletion of referenced models is blocked until their policy references are removed or changed.

## Inspect and validate execution

Expand Activity or open the execution debugger. Cognitive events show operation, engine, policy source, request/completion, skip, fallback destination, escalation and failure reason. Stable event IDs preserve live order across persistence and reload and avoid duplicate journal/message entries. Child events keep the child identity. The UI shows schema/capability incompatibilities before execution; runtime validation remains mandatory even if configuration changes after editing.

See the [spec](../.specs/features/cognitive-runtime/spec.md), [design](../.specs/features/cognitive-runtime/design.md), [real-engine evidence](../.specs/features/cognitive-runtime/real-engine-evidence.md), [browser evidence](../.specs/features/cognitive-runtime/browser-validation.md) and [independent verification](../.specs/features/cognitive-runtime/validation.md) for exact supported boundaries and reproduction. Actual tests used LM Studio Qwen, Cursor ACP, Kiro ACP and ai-memory. Closed child/Agency orchestration tests use a deterministic decision transport; it is not a live Jev claim. Live vector retrieval, a paid external provider and ACP children are not established by those tests.
