# Cognitive Runtime pivot design

**Status:** Decided, autorizado pela solicitação de implementação. Spec: `spec.md`.

## Architecture Overview

Um Agent, uma configuração opcional `executionStrategy`, um loop de tools no AI SDK. A estratégia controla a produção da próxima etapa: S2 Only usa o modelo normal; S2 First mantém o coordinator como coprocessador; S1 First usa uma ponte de execução que consulta o coordinator, emite tool calls fechadas pelo protocolo normal ou delega ao modelo configurado. Essa ponte não executa tools nem replica o agent loop. Após resposta textual final, consulta S1 antes de encerrar. Fallback sem progresso preserva a resposta final.

## Code Reuse Analysis

Reusar `DecisionModelContract`, registry, candidate builder, validator/materialization, `CognitiveRuntimeTurnCoordinator`, `AiStreamMapper`, ToolSet e executor. O SDK valida os argumentos e executa as mesmas tools, inclusive permissions, hooks e journal. Compaction e successful send_task continuam controlando parada. Jev só continua no adapter/registry existentes.

## Components

- `ExecutionStrategy` enum e resolver puro: absent => legacy; S1 First só toma controle em authority com backend; ACP/Copilot usam effective S2 First explicitamente.
- Orchestrator: timeout imposto pelo runtime, resultado válido e canonizado, refresh opcional de snapshot antes de materializar, retries limitados, capability fan-out/sequencial.
- Coordinator: estado completo por etapa, tool routing e args fechados; exposição de routingAction e planos genéricos previamente descartados.
- Ponte de execução no adapter de messages: usa prompt atualizado/params.tools como estado, ações sintéticas passam pelo SDK, `onProviderRequest` só em chamada real. Normalizar modelos via mecanismo SDK suportado ou suportar V2/V3 sem cast semântico.
- Delegação em S1 First: handlers existentes de subagent/advisor são conectados como `execute` no ToolSet; resultados preliminares mantêm eventos e o resultado final volta ao histórico SDK. Nos outros modos a interceptação anterior permanece.
- Config/UI: campo nullable preservado em DTO/entity/copy/portable/snapshot e migração idempotente; seletor de quatro strategies, modo anterior permanece.

## Alternatives rejected

- Reescrever streamText como loop próprio: duplica executor e arrisca hooks, handoff, compaction.
- Só forçar toolChoice no início: mantém S2 no controle e não entrega S1 First.

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Coordinator só antes do stream | ai.adapter.ts:295 | S1 não controla etapas | Ponte por etapa no mesmo loop |
| `valid=false` ignorado | decision-orchestrator.service.ts:177 | Escolha inválida materializa | Teste e fallback explícito |
| Snapshot estático | decision-orchestrator.service.ts | Decisão stale executa | Refresh e hash completo antes de aplicar |
| Plano backend pode discordar de seleção | decision-validation.service.ts | Capability inventada | Validar/canonizar pelo espaço |
| Args numéricos/boolean stringificados | argument-classification.service.ts | Input inválido | Preservar valores JSON enumerados |
| Loops remotos | ACP/Copilot adapters | Controle por etapa indisponível | Effective strategy e motivo explícitos |
| Checkout já alterado | Git status baseline | Commit incluir terceiros | Stage somente arquivos próprios, preservar worktree |

## Validation

Bun bounded com fakes, SDK real com modelo fake, testes de schema/migration/portable/UI. Sem benchmark. Typecheck global, formatter/lint focado e lint global reportado. Verifier independente com mutantes em scratch.

## Bounded continuation

Quando S2 termina um plano e S1 escolhe uma tool que requer conteúdo aberto, a ponte permite uma continuação generativa na mesma etapa; o SDK continua sendo o único executor. Se o provider insiste em prosa em vez da tool solicitada, preserva o texto e conclui após duas chamadas generativas na etapa. Não há repetição ilimitada sem progresso.

## System 1 Only

A revisão confirma que o Candidate Builder já usa schemas/capabilities do runtime, o objetivo vem do prompt e os resultados vêm do histórico do SDK. Não é necessário pedir ao System 2 que construa esses fatos. A quarta strategy usa a mesma ponte e o mesmo executor, mas a ponte recebe uma política sem geração e pode operar sem uma instância de modelo generativo. Ela emite somente calls validadas, conclusão permitida ou erro explícito de unsupported.

O resolver preserva `system_1_only` mesmo quando sua configuração está incompleta; a validação de execução recusa backend/authority ausentes. O action space carrega `allowSystem2: false`; o Candidate Builder substitui escaladas por `UNSUPPORTED`. O coordinator preserva esse resultado e a ponte impede que erros, baixa confiança, stale, argumentos abertos ou ausência de handler cheguem ao provider. O SDK continua responsável por schema, approvals, execução e limite de etapas.

Uma restrição local à execução, herdada por operações assíncronas internas e isolada entre conversas, protege providers e transportes generativos. Preparação de contexto usa caminho determinístico; status/resumos gerados e hooks/despachos que iniciam outros agentes não são executados nesse modo. Guards de transporte também protegem chamadores diretos. Chamadas MCP/custom/processos e filas sem propagação segura ficam fora dos candidatos, com limite explícito; seus schemas sozinhos não provam ausência de geração. Isso evita duplicar um segundo tool loop ou acoplar a decisão ao Jev.

Memory/knowledge continuam usando retrieval e seleção existentes. Ações fechadas executáveis são materializadas pelo mesmo ToolSet. Os planos atuais de subagent/advisor/workflow que dependem de conteúdo ou executor generativo encerram como unsupported; não viram instruções para um modelo. Novos provedores de candidatos de domínio podem ampliar esse espaço posteriormente sem mudar a strategy.


Na preparação de knowledge, o modo fechado executa somente o domínio `knowledge_gate` habilitado; rejeição ou seleção ausente não pode ampliar o contexto para todos os chunks. Desabilitar explicitamente esse domínio preserva o retrieval determinístico autorizado. Um plano de memory/subagent/workflow sem handler fechado não pode ser descartado silenciosamente quando outra tool for selecionada: a etapa encerra unsupported antes de executar ou concluir. Erros de preparação atravessam o mesmo caminho de persistência de falhas.

## Configurable Cognitive Policy evolution (active design)

Status: decided by implementation mandate, 2026-09-19. Historical design above remains compatibility background.

### Architecture decision

Extend the existing cognitive-runtime with a versioned CognitivePolicy, an engine catalog over existing decision/model/ACP repositories, and a route resolver. Keep DecisionModelContract for closed selections and AiPort/AiContract for generation. The shared coordinator routes each decision domain, validates through the existing candidate/decision services, and emits durable operation events. Message execution consumes the same policy for loop control and open operations. Context adapters apply memory/Knowledge choices before insertion. There is one tool executor and one memory persistence lifecycle.

Alternatives rejected: a new all-purpose provider store duplicates secrets/model configuration; a second independent agent loop duplicates permissions/cancellation/history; adding more ExecutionStrategy enum combinations cannot represent per-operation composition.

### Policy contract

`cognitivePolicy: { version: 1, preset?: ExecutionStrategy, controller: 'generative' | 'closed', routes: Partial<Record<CognitiveOperation, CognitiveRoute>>, deniedEngines: EngineRef[], memory: {...}, knowledge: {...}, children: {...} }` is nullable on Agent. The preset is descriptive provenance only. Routes contain ordered `engines` references (`kind: decision | model | acp`, existing UUID `id`), `fallbackOn` triggers, `onUnsupported: error | skip`, `timeoutMs`, `maxRetries` and optional `minConfidence`. Missing routes are disabled; generation cannot be inferred from an unrelated model field for explicit policies. Legacy resolution returns a policy with `source: legacy` and an explanation of effective defaults without changing stored rows.

Operations: loop, reasoning, generation, coding, tool_selection, tool_arguments, memory_selection, memory_write, knowledge_selection, context_selection, subagent_selection, workflow_transition. Required capabilities derive from the operation. Descriptor capabilities include selection, ranking, generation, reasoning, coding, vision, structured_output, confidence, speculative_fan_out, tool_calling, external_loop. Capability claims reflect concrete adapter support; no vendor-name tests in domain logic. A model may implement both closed selection through validated structured output and open generation. ACP descriptors disclose their external-loop boundary.

Memory policy exposes retrieval enabled, scopes, selection fallback, write mode and existing budgets. Knowledge exposes retrieval enabled and selection fallback (`retrieval_order`, `skip`, `error`). Runtime ranking is an explicit deterministic option, not a fake engine. Named children use their own saved configuration; dynamic child inheritance is explicitly snapshotted and observable. Denied engines are checked at invocation, not only in UI.

### Integration and compatibility

Nullable simple-json column and idempotent seed; Agent DTO, clone/copy, snapshots, portable schema/projection/import/reconciliation and reference guards all preserve policy. Engine references reuse provider/model configuration and retain distinct model identity. Legacy fields remain untouched and valid; null clears the policy to legacy behavior. API returns effective policy/catalog diagnostics for inspection. UI provides preset selection and progressive per-operation editing. Existing journal/debugger feeds display cognitive events with user-readable explanations.

### Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Memory routing currently only prose after injection | messages/outbound/adapters/ai.adapter.ts | Policy would appear effective but context already leaked | Filter in context preparation before model input |
| Knowledge best-effort gate retains all on failure | messages/outbound/adapters/knowledge-context.adapter.ts | Hidden context pollution | Explicit fallback choice and outcome event |
| Private ACP loop | acp-stream.adapter.ts | Cannot truthfully promise local step authority | Capability validation for explicit policy; preserve legacy behavior |
| Raw advisor stream bypasses cognitive coordinator | advisor-executor.adapter.ts | Child engine differs from declared policy | Route through child execution boundary |
| Portable backend-kind refs collapse identity | harness portable projection | Multiple decision engines collapse on round-trip | Preserve stable distinct refs |
| Shared checkout has concurrent S1 Only edits | baseline patch in /tmp | Lost changes or commits of unfinished work | Independent new-file foundation first; integrate after reconciliation |

### Validation approach

Start with schema/resolver unit tests and live baseline failures. Test actual SQLite migrations, API and portable round-trip. Extend real HTTP/SSE harness for deterministic failure/stale/cancel/permissions. Separately run an authenticated ACP/local engine with isolated memory and Knowledge fixtures. Browser validates preset/custom saves and operation events. Full relevant gates and independent adversarial verifier close the feature; unavailable engines remain unverified, never a fabricated PASS.

Policy foundation bounds: route deadline integer 100..300000 ms (default30000), retries0..5 (default0), optional confidence0..1, memory maxResults0..100 (default6). Duplicate route/deny refs and fallback triggers reject. Scope values reuse user/project storage enum. Preset native decision routes retain existing 2000ms and one stale retry unless legacy tuning overrides; model-backed decision routes default to an explicit editable 30000ms. Confidence0.7 applies only when the selected adapter reports confidence. Generation routes expose a 120000ms default.

### Explicit cross-operation escalation (T21)

Decided: route fallback chooses another engine for the same operation; `escalateTo?: reasoning | generation | coding` explicitly requests a different configured operation only after a permitted `fallbackOn` trigger. A route cannot escalate to itself or to an absent/empty route. Closed-controller mandatory action/tool choices cannot silently skip into generation. System 1 First preset sets `escalateTo: generation` for loop, tool_selection and tool_arguments, preserving its intended escalation while showing the rule. System 1 Only has no escalation. Model-backed closed selection may invoke a model only in a narrowly authorized selection scope; it does not authorize open or auxiliary generation.

### Generative operation execution (T22 refinement, decided)

Explicit policies use the same provider configuration and AI SDK executor. A lazy model facade binds each generative call to an operation route (`loop`, `generation`, `reasoning`, `coding`, `memory_write`) and journals the participating engine. It never resolves the old Agent model as an implicit substitute. Named reasoning/coding operations are exposed as runtime-owned cognitive tools, so the controlling engine explicitly requests them instead of prompt classification silently changing engines. Closed control escalates only through the declared destination route.

Retries/fallbacks are limited to the configured triggers and engines. A streaming attempt can switch engines only before publishing substantive output. After output is published, a failure propagates with its provenance rather than replaying potentially executed effects. Cancellation never retries or falls back. Model-backed closed selection gets a narrow provider authorization scope; auxiliary generative services remain forbidden by the existing closed-run guard.

ACP engines preserve their existing external loop. They cannot claim runtime-owned selection or memory-write capabilities. Presets omit an ACP-only memory-write model route; memory tools remain controlled by the explicit memory write mode and existing permissions.

### Optional combined context selection (T24 refinement, decided)

`context_selection` is an optional second stage after memory and Knowledge retrieval/selection. The runtime presents only the resulting optional memory entries and cited Knowledge fragments as closed candidates, with provenance and bounded excerpts. A configured engine may keep a subset before the contexts reach any generative model or ACP. Mandatory system instructions, permissions, tool schemas and conversation history are outside this decision space. The existing `knowledge_gate` subset validator is reused with an explicit operation override restricted to `context_selection`; telemetry retains the actual operation. An absent route adds no selection stage. A present empty route is an explicit unsupported configuration, handled only by its declared skip/error rule. There is no implicit substitute engine.

### Explicit invocation boundary (CRU-27 refinement, decided)

Each explicit Agent run carries its policy through asynchronous execution. Provider access is authorized narrowly for a configured operation and exact engine reference by the decision/model routing boundary; resolving or invoking a cached model from an unconfigured auxiliary service fails explicitly. This does not relax the existing no-open-generation guard for a closed run. Ancestor denied engines remain denied when a named child runs its own policy or a dynamic child uses an inherited snapshot. Named legacy children resolve their own saved configuration as the child boundary, preserving the distinction between own configuration and inheritance. Cancellation and generator next/return/throw must retain the boundary. Shared invocation guards depend on pure shared types; domain error imports remain compatible through re-exports.

### Finite child missions (T25 refinement, decided)

A closed parent can delegate the exact current user goal supplied by the runtime. The runtime exposes a separate executable tool for each permitted closed advisor, with the mission constrained to a schema literal; a dynamic child can use the same goal and the parent system instructions as literals with the documented inherited snapshot. No decision engine writes a new mission or selects an unoffered child. Named child permissions and closed policy are reloaded before execution, ancestor denials remain active, and one run-scoped budget bounds count, uniqueness, concurrency and depth across tool refreshes. The existing advisor/subagent executors and shared AiContract execute these calls and return their events/results through the existing SDK tool loop. Generic delegation, open instructions and materialized plans without an executor remain unsupported in closed runs. This extends the finite executable action space without relaxing the no-generation boundary or creating a second loop.

An Agency can likewise expose an existing `send_task` executor with the current task instruction as a literal and only authorized transition IDs as closed candidates. A workflow plan becomes a tool call only when that concrete executor exists; it still reloads the current route and passes through the production transition validator. Terminal labels derive from the offered terminal identity. Open handoff instructions, missing executors and unimplemented workflow actions remain explicit unsupported outcomes. Explicit policies decide inside the shared executor, without the historical best-effort workflow prompt hint.

### Memory write argument routing (T23 refinement, decided)

`memory_write` selects the engine responsible for open arguments of an authorized memory mutation tool. For a closed controller, the runtime routes the original argument generation directly to this operation. For a generative controller, its tool call is the mutation intent; an explicit argument-authoring step delegates the complete supplied schema and draft intent to `memory_write` before executing the tool. The writer receives only the tool description, schema and intent. JSON is generated as text and validated locally, matching the existing decision-model adapter; the policy capability does not require provider-native structured-output support. This second inference is observable through the existing cognitive operation events and exposes its final arguments through the execution callback. The runtime does not guess writable content fields from their names or construct another tool loop.

The runtime recognizes the existing six memory mutation tool names and classifies their supplied schemas through the existing argument classifier. It pins supplied closed values, validates the authored object against both the original JSON schema and runtime schema validator, checks current tool membership/schema again after inference, then invokes the existing authorized executor. The writer never executes tools. Missing routes preserve the current explicit loop/argument behavior; empty configured routes and unavailable writers fail without an implicit loop-model fallback. All-closed mutations bypass generation. `writeMode: disabled` blocks mutation, and cancellation remains terminal before execution. Configured engine fallback/retry/deadline remains owned by the existing model router; SDK automatic retry is disabled.

Only `write_operational_memory` is registered by the current `MemoryTools`; the other five names remain recognized for legacy/custom exposure. Its nested provider schema is opaque in the outer tool definition and is available through authorized MCP schema discovery. The writer may author the open argument object from the controller's intent; the original gateway still validates the selected provider operation, provider-specific argument schema, server-fixed target and evidence before any write. It cannot gain a capability absent from the existing runtime tool surface. Closed-controller original authoring and generative-controller delegated authoring must not both run for the same call.

The `sourceIds` parameter of the operational memory tool (and its historical investigative counterpart when exposed with that parameter) is evidence provenance, not prose for the writer to invent. The runtime keeps the exact validated intent IDs, or keeps the field absent when none were supplied, and constrains that property in the writer schema. The production curation audit still verifies those IDs against the permitted batch. This explicit contract rule does not freeze unrelated open parameters by naming convention. Real local inference reproduced an otherwise valid write being rejected after the writer invented an empty evidence list; preserving provenance fixes that case without relaxing either schema or audit validation. Typed memory argument authoring and model-backed closed selections both use temperature zero to reduce variation in JSON/schema responses. Malformed output remains an explicit error; this does not introduce an automatic retry or another engine.

### Role semantics and unsupported settings (T22 clarification, decided)

A generative loop engine owns the control dialogue, including its own generated messages and tool calls. A closed loop supplies validated finite actions and completion. `reasoning`, `generation` and `coding` are explicit delegated operations exposed as runtime tools and as escalation destinations; they are not automatic classification of every sentence or task. The UI names and explains them as assistance/delegated generation. Configuring a coding engine does not silently reroute the whole task. The journal records the actual request and engine for each delegated operation. This preserves a single executor and avoids an unrequested second final-answer generation in every preset.

`onUnsupported: skip` can skip optional selection stages; it cannot fabricate a result for a required generative invocation, tool argument, action or transition. Those required calls fail explicitly if no compatible configured engine can perform them. Confidence thresholds require an adapter that reports confidence; output/tool schemas and current capabilities remain mandatory regardless of thresholds. Context retrieval selectors cannot escalate to open generation: their only output is a validated subset or the configured deterministic fallback.

### Operation events without a project trace (T27 refinement, decided)

Cognitive operation events use one asynchronous run-scoped channel shared by nested Agent execution. A top-level stream emits uniquely identified `cognitive-operation` chunks even when no project trace exists, while the journal receives the same validated payload when available. Child attribution is explicit through Agent ID; independent concurrent runs cannot exchange events. The channel includes only operation, configured engine identity/name, outcome, source, reason and compact summary. The stream preserves the original return value and drains queued audit events before propagating generation errors. The use case persists these chunks alongside ordinary execution parts and sends them through the existing SSE stream.

### Closed controller open-operation boundary (T21 refinement, decided)

A closed controller with any explicitly configured open operation (`reasoning`, `generation`, `coding`, `memory_write`) can dispatch that operation through the exact configured invocation guard. This permits a dedicated memory writer without creating a general generation fallback. Selecting `SYSTEM_2` is an unsupported closed decision: only its route's matching `fallbackOn: unsupported` and explicit `escalateTo` authorize cross-operation escalation. An unrelated generation route never authorizes it, and a coding target requires no generation route. The System 1 Only preset still contains no open operation routes.

### Closed child and Agency loop integration (T25 refinement, decided)

Closed child tools decorate only declarations already returned by the existing ToolSetBuilder. This preserves the effective permission surface and the curation-task allowlist; the adapter never recreates an advisor removed by the builder. Dynamic delegation requires an offered `spawn_subagent`. One child budget survives every tool refresh. Before effects, the wrapper rebuilds the undecorated authorized tools and reloads the named child's own policy. SDK-executed child tools are marked as such so stream interception cannot dispatch them twice. The composite `cognitive_delegate` is reachable only through the explicit DELEGATE/subagent-selection path, never as a generic tool-choice candidate.

A bounded array with a finite item domain is closed when its `maxItems` is a safe integer from zero through 100. The runtime does not materialize the Cartesian product. Dedicated subset selection supplies the values; both the offered JSON schema and the original runtime schema validate cardinality, membership and uniqueness before any effect. Arrays without a finite cardinality bound or with open item domains remain open. This supports the finite composite delegation input without admitting generated child missions.

For an explicit policy, workflow selection follows tool routing. It runs when `send_task` was selected or when the loop declares completion while an authorized transition tool is available; it does not run before ordinary work and cannot force an early handoff. A materialized workflow destination owns the corresponding closed arguments, avoiding a second competing argument-selection decision. The wrapper constrains the instruction to the exact current mission, refreshes StepContext and the route catalog, and invokes the original unwrapped `send_task` executor with its required terminal label. Existing legacy domain order is unchanged. Memory and Knowledge/context selection run during context preparation and are not repeated on every tool step.

Cognitive events and ordinary stream parts retain their observation order in persisted conversation and task history. Authoritative authored tool arguments replace the initial draft even when shorter; subsequent duplicate drafts cannot overwrite them. Legacy executions without cognitive events retain their existing persistence path.


### Auxiliary calls outside the Agent execution scope (T30, decided)

The activity API and manual compaction can run outside the per-run asynchronous policy scope. They now read the persisted Agent policy. Any explicit policy disables the separate global activity model/ACP and selects the existing deterministic compaction checkpoint path without resolving the legacy Agent model or global compression model. A configured generation or memory-writer route does not implicitly authorize these auxiliary tasks. Checkpoint metadata records the explicit policy and deterministic mode; durable history remains intact. Legacy behavior is preserved. Independently configured lifecycle behavior Agencies remain explicit persisted Tasks, governed by their own Agents, rather than hidden direct SDK calls. API/use-case/SQLite regression proves zero model resolutions and retained/reloaded checkpoint content for both closed and generative policies.

### Final adversarial integration refinements (T30, decided)

A named legacy child keeps its legacy strategy and model sequence; its nullable policy is not converted into an explicit Agent policy. The derived own-policy boundary authorizes only the exact current engine during provider resolution and cached model invocation. It does not authorize every callback in the child scope. Ancestor denials and sibling isolation continue to apply.

For explicit mixed arguments, a selected tool/property/value that no longer exists in the refreshed schema is terminal before inference. Returning an unconstrained generation request would discard the decision and is forbidden. Legacy lenient behavior remains unchanged.

The model router can accept a semantic output validator for non-streaming authoring. Validation runs inside the same bounded attempt before `completed`; invalid JSON/schema becomes the explicit `invalid_decision` failure trigger. Memory writing still validates the authored result and current authorized executor immediately before the write. A failed write never retries inference or persistence. Streaming with this output validator is explicitly unsupported because a published partial response cannot be retracted safely.

### Legacy child model invocation (CRU-01/22/27, decided)

Named legacy children keep their own persisted null policy, legacy strategy and ordered model fallbacks. Their execution receives an inspectable policy snapshot for the shared provider boundary and inherits ancestor denied engines; this snapshot does not switch their old runtime branch into explicit-policy execution.

The runtime authorizes only the current hydrated model UUID with the operation described by its own legacy snapshot (loop for System 2 control, generation for System 1 First), first during AiPort model resolution and again during each cached doGenerate/doStream call. It does not authorize the whole child generator or tool callbacks. Every invocation rechecks the current child policy and accumulated deny set. A cached sibling model cannot borrow another child policy, and a plain unresolved SDK model string is rejected.

Regression evidence: an actual persisted AdvisorExecutor→AiAdapter→AiPort execution previously failed unconfigured_invocation before any HTTP request. After the fix, a legacy child and explicit sibling concurrently call their distinct own models and complete tool sequences, a legacy primary HTTP400 falls back only to its configured model, and an ancestor deny prevents all provider calls. Unit tests verify invocation scope restoration after model resolution and both SDK method calls.

A legacy child emits one operation lifecycle per actual model attempt through the existing DecisionTelemetryService. Requested is emitted only when the first SDK invocation begins, so a System 1 First loop that finishes with closed decisions does not falsely report generative inference. Completed follows the existing SDK loop; rejected/fallback follow the existing catch and next-model decision only if an actual invocation occurred. A closed-loop failure before provider invocation therefore cannot attribute a rejection or fallback to an unused model. The source remains legacy; Agent ID, exact model ID/name and configured fallback destination are observable through the same event sink, journal and persisted stream schema. A free parent conversation (without project trace) proved identical child events in live output and reloaded message streamParts.

Final integrated worker gate: 60 tests, 284 assertions in eight files, /tmp/lilka-cognitive-t30-runtime-final-regression.log. The final two telemetry regressions were reproduced before correction in /tmp/lilka-cognitive-legacy-final-audit-red.log (2 failures).

### Closed child result transport (CRU-22/23, decided)

The existing child result contract is textual. When a child completes without authored text, the shared stream bridge now returns a JSON object containing its actual, correlated tool results (toolCallId, toolName, output). It forwards tool-result stream parts as well. This projection introduces no generative request and supplies no invented interpretation of the result. Existing authored answers remain unchanged. Errors, cancellation, uncorrelated tool results and an exhausted tool-step finish never produce a fabricated completion report.

Production parallel and sequential closed-parent scenarios previously persisted child results with empty text. The regression now makes each child tool produce an unpredictable UUID and proves the exact output survives in the persisted cognitive_delegate tool result and the next parent decision state's artifacts, with zero generative calls. Final outcome gate:31 tests/147assertions in five files, /tmp/lilka-cognitive-child-return-green.log. The separate stream-result unit gate also verifies existing prose preservation, correlation and failure.


### Copilot legacy child transport (CRU-01/22/26/27, decided)

GitHub Copilot retains its existing SDK transport and null-policy sequencing. A legacy child passes its hydrated model identity and effective legacy operation to the adapter. The adapter validates that exact identity before creating the client and immediately before sending the request, and emits requested only when the request is about to be sent. Neither the whole generator nor SDK/tool callbacks run with model-invocation authority. A persisted Advisor→AiAdapter→Copilot SDK fixture proves requested/completed for the exact child model and zero extra sends for an ancestor deny. Adapter tests reject missing/wrong operation/denied identities before creating any external client. The provider itself was not authenticated/executed against the external GitHub service in this isolated regression; the production Nest path and transport SDK boundary are exercised with a finite session fixture.

### Final quality correction (decided)

ChildResultCollector now owns correlation by toolCallId/toolName and the successful tool-only result projection; childRuntimeTextStream remains a transport adapter. Existing five correlation/prose/failure tests and actual persisted parallel/sequential parent runs remain green. This extraction reduces the generator finding from critical/all to moderate/cognitive. The remaining transport dispatch branches are reviewed explicitly, not hidden by a generic baseline.

Global closure gate: bun run check and bun run build both pass on the final worker source. Logs /tmp/lilka-cognitive-global-check-closure.log and /tmp/lilka-cognitive-global-build-closure.log. The full root suite already passed independently; no duplicate full suite was started by this worker.

### ACP external loop operation boundary (T30 refinement, decided)

- ACP is an external loop controller. Only loop, memory_selection, knowledge_selection and context_selection are supported when any ACP can control the loop. The three selectors run in Lilka before ACP dispatch. Every other configured operation is diagnosed by the shared catalog/Client helper and rejected before real process/connection creation, including model-backed reasoning/generation/coding/memory_write helpers that ACP cannot invoke. The check derives unsupported operations from the full domain operation list, so future operations default to rejected.
- Generative presets containing both ACP and model engines preserve their loop order but omit delegated auxiliary routes. A closed System 1 First controller still installs model auxiliaries and explicit generation escalation; unused legacy ACP entries do not prohibit this.
- Legacy null-policy execution is unchanged. Its inspection preserves the old execution sequence and no longer advertises a delegated generation helper unavailable to ACP. The regression asserts source=legacy and no mutation of the original configuration.
- ACP supports memory.writeMode=disabled for Lilka-managed memory tools. Such tools are absent from workspace bridge grants and are rechecked before HTTP execution; allowed memory reads remain available. No new cognitive route is required. This does not claim control over unrelated third-party MCP servers or the ACP product's private internal storage.

### Model transport capability boundary (T30 refinement, decided)

Model skills do not imply a compatible LanguageModel transport. The installed GitHub Copilot subscription integration executes an external agent SDK; it is not an OpenAI-compatible model adapter. One shared adapter helper declares that transport limitation. The engine catalog projects no internal-operation capabilities and an explicit unavailable reason; model-backed selection, generative routing and configured direct AiPort resolution reject it before creating an incorrect provider. The Client explains the limit and retains Legacy settings. Ordinary compatible providers and the existing null-policy Copilot SDK path are unchanged. Vendor identity is used only to identify the installed adapter protocol, never to infer reasoning quality or cognitive capability. No parallel loop is introduced to hide an unsupported combination.
