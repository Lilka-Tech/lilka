# Hook + Action runtime

Hooks are the configurable extension point for an Agent run. A lifecycle event selects an immutable plan of Hooks, each Hook selects ordered Actions, and each Action can return a typed effect. The core Agent, Engine, Tool, conversation, and scheduler still own their normal work. Configuration is stored at User, Project, or Agent scope and is visible through the same preview and execution inspection APIs used by the UI.

## Lifecycle boundaries

The runtime publishes five stable boundaries: `run`, `turn`, `context`, `model`, and `tool`. Each can publish `before`, `after`, or `error`; `run`, `turn`, `model`, and `tool` can also publish `cancel`. The persisted Hook schema rejects `context.cancel`. An event carries an operation ID, the captured run ID when available, scope IDs, and safe metadata such as trigger kind, operation kind, Tool name, and context token count. The lifecycle emitter deduplicates a boundary, phase, and operation ID within its instance.

Conversation and child-Agent runs enter the same lifecycle. A scheduled or manual trigger enters a normal run with its trigger provenance. A Tool call invokes its `tool.before` plan before the authorized execution and its `tool.after` or `tool.error` plan after the result. Context preparation and model calls use their own boundaries. Event names describe the stable operation, not a particular feature or Engine strategy.

Source contracts: [`stable-agent-lifecycle.ts`](../src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts), [`hook-contracts.ts`](../src/server/shared/hooks/hook-contracts.ts).

## Ownership and effective resolution

Every definition stores an owner (`user`, `project`, or `agent`), event, `override` or `compose` resolution, enabled state, condition, integer order, revision, Actions, and optional migration source. The resolver captures and freezes the effective plan before its Actions run. An active run keeps that plan if a definition changes; the next run receives the new revision.

| Chain | Selection | Execution |
| --- | --- | --- |
| Override | Check Agent, Project, then User. The first applicable explicit definition wins. A disabled winner ends only this chain. | Run its Actions if enabled. |
| Compose | Collect every enabled, applicable definition from User, Project, and Agent. | Run definitions in User → Project → Agent order. Within one scope, order by integer `order`, then persisted ID. |

The two chains are resolved independently. An enabled override joins the composed definitions at its scope position; a disabled override does not suppress compose Actions. A false condition skips its definition or Action and is recorded in the plan. When nothing matches, the core lifecycle continues without an implicit Action. The preview reports `resolution.mode` from the selected plan: `mixed` when override and compose both contribute, `override` or `compose` when only one contributes, and `empty` when neither contributes. `winnerId` and `disabled` retain the override decision even when that chain contributes no Actions; definitions and evaluations explain the complete plan.

Condition expressions are bounded trees of `all`, `any`, `not`, comparisons, `in`, and `exists` over an allowlisted metadata path. The schema limits nesting to six levels and limits list sizes. Unsupported fields and invalid references are rejected before persistence.

Source: [`effective-hook-plan-resolver.ts`](../src/server/lilka/hooks/application/planning/effective-hook-plan-resolver.ts).

## Actions and effects

Actions are reusable configurations with an ID, enabled state, order, optional condition, and failure policy. The persisted kinds are:

| Kind | What it calls |
| --- | --- |
| `agent` | A registered Agent with a saved prompt template resolved from supported event variables. The child uses its own Engine, Tools, Hooks, and Harness, with a bounded action path. |
| `command` | The controlled project/workspace process boundary with timeout, output limit, and cancellation. |
| `script` | A registered Skill script reference and declared arguments, executed through the controlled process boundary. Inline executable code is not accepted. |
| `tool` | A Tool available to and permitted for the Agent and Project. |
| `mcp` | An authorized MCP server and Tool name. |
| `retrieval` | User memory, Project memory, Knowledge/vector content, file text, or configured `AGENTS.md` instructions. User and Project memory stay separate. |
| `transform` | A registered transformation such as context compression or shell-output RTK filtering. |

An Action cannot directly mutate the run. It returns typed effects that the coordinator validates against the event before applying: `context.append` and `context.replace` at context boundaries, `tool.input.patch` before a Tool, `tool.output.patch` after a Tool, `run.metadata.patch` at a run boundary, and `reaction.dispatch` after a run or turn. Context content is passed through protected references. The execution trace records effect types and safe source identity rather than raw protected content.

The configured failure policy is `continue`, `stop`, bounded `retry`, or `fallback` to another Action ID. Persistence rejects missing or cyclic fallback targets. Cancellation prevents pending synchronous Actions and unvalidated partial effects. An asynchronous reaction persists a dispatch identity before publication, uses an atomic claim for retry, and reports its failure separately from the completed run.

Sources: [`hook-contracts.ts`](../src/server/shared/hooks/hook-contracts.ts), [`hook-runtime-coordinator.ts`](../src/server/lilka/hooks/application/runtime/hook-runtime-coordinator.ts), [`hook-reaction-dispatcher.ts`](../src/server/lilka/hooks/application/reactions/hook-reaction-dispatcher.ts).

## Context, memory, and Tools

Context behavior is selected through `context.before` and, where applicable, `model.before` Actions. The configured order can retrieve User or Project memory, Knowledge, or files; rank/filter content; load instructions; and choose compression. A compression transform selects the core compressor only when its condition matches. `AGENTS.md` loading retains the existing side-chat inheritance and cache decision, which appear as safe metadata in the trace. No Project memory or RTK flag is read as a parallel runtime policy.

Tool input and output patches cross the same lifecycle for model Tools, ACP workspace tools, and child Agent Tools. The Tool remains subject to its normal permission, schema, and project ownership checks after the pre-Tool plan. A selected Engine must support the required capability or follow its explicitly configured Engine fallback. A local decision model can be an Engine adapter inside normal Agent execution; no Hook or Action kind is named for System 1 or System 2.

## Configure and inspect

The `HookConfigurationRouter` exposes `listHooks`, `validateHookDraft`, `createHook`, `updateHook`, `deleteHook`, `previewEffectiveHooks`, `inspectHookExecutions`, and `hookMigrationDiagnostics`. Mutations require an authenticated actor. Updates and deletes require the expected revision. Validation reports field paths and stable diagnostic codes; it does not replace the user's unsaved draft. The preview uses the same resolver contract as runtime, while execution inspection pages safe events by cursor and Project ID.

The client exposes User, Project, and Agent scoped editors. Configure where the Hook is owned, then inspect the effective plan to see inherited definitions, the winning override, Action order, references, conditions, and disabled state. Agent Action editing previews a redacted resolved prompt; script editing previews the registered invocation and its limits. Execution inspection shows status, timing, attempt, safe effect summary, and correlated IDs without protected memory or secrets.

Sources: [`hook-configuration.dto.ts`](../src/server/lilka/hooks/inbound/dtos/hook-configuration.dto.ts), [`hook-configuration.router.ts`](../src/server/lilka/hooks/inbound/routers/hook-configuration.router.ts).

## Migration and portable state

`LegacyHookStateMigrationSeed` reads old SQLite columns and tables defensively. It maps supported Project flags (`injectMemoryContext`, `useRtk`), compression settings, session instructions, and User-memory defaults into Hook definitions. Unsupported or missing legacy references produce non-secret diagnostics with source identity; they do not silently select another executable. The migration is idempotent and can run again on the same database. Legacy fields remain readable only by migration and schema-compatibility code, not by the live execution path.

Project snapshots export and import portable Hook definitions, Action order, conditions, failure policies, and external reference requirements. A missing recipient reference leaves a diagnostic or disabled binding for review. The current snapshot version is Hook based; it does not emit a System Behaviors package. Agent copy and Plugin import carry the same Hook contract. A registered Skill root remains read only; any executable copy is created under Lilka-owned workspace storage.

Sources: [`legacy-hook-state-migration.seed.ts`](../src/server/lilka/hooks/outbound/migration/legacy-hook-state-migration.seed.ts), [`project-snapshot.schema.ts`](../src/server/shared/schemas/project-snapshot.schema.ts).

## Add a capability

1. Choose the existing lifecycle boundary that owns the effect. Add a new boundary only when the core operation itself is new, not to name a feature.
2. Add a reusable Action configuration and its reference validation to [`hook-contracts.ts`](../src/server/shared/hooks/hook-contracts.ts). Keep conditions on allowlisted event metadata.
3. Implement the authorized executor and a typed effect. Add the effect to the boundary allowlist only when it can be applied atomically there.
4. Expose the configuration in the scoped editor and safe preview; make failures and missing references explicit.
5. Cover scope resolution, disabled inheritance, authorization, cancellation, effect application, trace redaction, persistence, and migration or portable import as relevant. Regenerate the tRPC client and test manifest.

Keep the capability's own business state in its owning module. Hooks decide **when** an authorized capability runs and which validated effect crosses the lifecycle boundary.
