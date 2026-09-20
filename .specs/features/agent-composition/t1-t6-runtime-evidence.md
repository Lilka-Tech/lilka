# T1/T6 composition runtime and agent seeds evidence

Date: 2026-09-19. Scope: composition authority, decision contract, Jev transport, legacy migration, four editable agent seeds, and representative execution. This is scoped evidence, not a declaration that the complete product or real Jev integration passed.

## Delivered behavior

The persisted `cognitivePolicy.routes.loop` and controller capabilities now determine execution. Preset labels are provenance. Direct predicates (`isDecisionLed`, `isDecisionOnly`, `permitsGenerativeExecution`, `hasDecisionCapabilities`, `decisionHasAuthority`) replace runtime branches on the four-mode enum. Optional operation routes remain visible model dependencies. No absent generation route is synthesized for an explicit composition.

Decision completion can return the accepted provider-neutral `OperationalResult` as deterministic JSON, including original context/artifacts, candidate choices, criteria, and separate probability/confidence measures. The SDK transport reports zero generation usage for that path. UI rendering of that schema belongs to T5.

The Jev adapter now sends the documented TypeSafe request (`questions[id].instructions`, `questions[id].criteria`) instead of the earlier `instruction/options` stub protocol. Local conditional metadata is not sent as unsupported API fields. Runtime validates candidate membership and discards inactive conditional answers. Missing answers abstain, invented candidates are invalid, and missing routing never grants generation. Sources checked: https://docs.typesafe.ai/api, https://docs.typesafe.ai/primitives/choice, https://docs.typesafe.ai/introduction/quickstart. These describe independent finite Choice questions, not an LLM tool-call protocol. Explicit confidence remains distinct from exclusive-candidate probability.

`AgentCompositionSeedService.install` / `AgentRouter.installCompositionSeeds` installs four ordinary project Agents. The first presets use actual advisor permission rows pointing at the opposite only Agent. Decision seeds explicitly use their configured decision engine for loop/tool selection/arguments/advisor selection; they have no implicit generative role. Installation is versioned and idempotent through `lilka_agent_seed_installation`; reruns return existing edited Agents. Missing engines/credentials are returned as diagnostics. Installation does not activate a trigger. No model/provider is selected on the user's behalf.

Aggregate auxiliary limits are optional `children.maxCalls`, `maxConcurrent`, `maxDepth` with effective defaults 3/3/3. Per-binding limits remain additional bounds. Configured iteration beyond three is executable. Named nested consultation requires the target ID in both caller and child, the synthetic tool name in the parent binding, and intersection of all context, permission, control, and limit policies. Dynamic team coordination retains its existing ownership. Child tool construction filters the final runtime surface, preventing automatically injected guide tools from escaping an empty grant. Depth restrictions are inherited and only narrowed. Attempts include failures; active slots release on completion/error/cancellation.

## Migration and preservation

- `legacy-composition.ts` converts legacy settings once at create/update/startup boundaries; an existing explicit policy is retained unchanged.
- Startup backfills missing policy while retaining legacy columns and unrelated fields. Legacy shadow selectors stay observational through `decisionParticipation: shadow`.
- Legacy primary/fallback engine order is retained. A previously available generation fallback becomes an explicit generation dependency. Unused invented reasoning/coding/memory-write routes are removed; ordinary generative agents do not gain extra generation tools.
- Raw legacy ACP commands are registered with their exact command, arguments, and environment and linked into the composition without executing them. Arguments containing commas cannot be represented faithfully by the old provider simple-array storage; those rows are left unchanged with a pending migration reason. Invalid legacy settings likewise remain unchanged with a recorded reason.
- The legacy compatibility resolver remains at unmigrated/invalid boundaries; explicit-policy execution no longer derives behavior from the preset name. The runtime uses deterministic context compaction for explicit compositions instead of a hidden generative compression behavior; migration metadata records that necessary change.
- Generic asynchronous event-trigger dispatch still cannot transport the closed caller's authorization boundary and stays suppressed there. The explicit conversation processor owns its configured trigger and origin policy separately. Removing this guard would enable indirect unconfigured generation.

## Assertions

| Requirement | Test assertion location |
| --- | --- |
| Preset name cannot lock an edited primary; no invented capability | `test/unit/server/lilka/modules/cognitive-runtime/composition-authority.test.ts:19`, `:60` |
| Preserve authority/order, SQLite unrelated fields, inline ACP, migration idempotence | `test/unit/server/lilka/modules/cognitive-runtime/composition-authority.test.ts:41`; `test/integration/server/lilka/cognitive-runtime/cognitive-policy-persistence.integration.test.ts:21`, `:79` |
| Exact documented Jev wire / conditional answer handling | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:144`, `:193`; `test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts` |
| Probability is not confidence; absent/invalid output cannot grant a fallback | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:423`, `:447` |
| Decision-only structured conclusion has zero tool/provider/generative effects | `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts:862` |
| Seeds use real links and preserve user edits on reinstall | `test/integration/server/lilka/cognitive-runtime/composition-seeds.integration.test.ts:24` |
| Four presets, consultation with resumed control, edited only composition | `test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts:67`, `:88`, `:101`, `:158` |
| Nested permission intersection, aggregate attempts, concurrency release | `test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts:62`, `:103`; persisted nested scenario in `composition-seeds.e2e.test.ts` |
| Four iterative calls, fifth blocked; inherited depth; cancellation | `test/unit/server/lilka/modules/messages/outbound/adapters/closed-child-tools.test.ts:120`, `:138` |
| Credential readiness without exposing a secret | `test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-catalog.service.test.ts:98` |

Two earlier assertions were superseded deliberately: preset-specific carrier name `System 1 Only` became `Decision runtime` while no-provider/no-ACP assertions remain; advisors with no explicit nested grant remain leaves but no longer structurally forbid configured nested links. Initial DONE remains forbidden for legacy completion without a result, and is allowed only when the explicit decision produced a structured result. Explicit migrated generation tools are visible dependencies, so the revoked-tool regression asserts revoked tools absent while that separately configured capability remains.

## Executed deterministic gates

1. `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime test/integration/server/lilka/cognitive-runtime test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts test/unit/server/lilka/modules/agents/domain/use-cases test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts`

   505 passed, 17 opt-in integration skips, 0 failed, 1,943 assertions across 58 files (6.78s). Log `/tmp/lilka-composition-final-tests.log`. This was before the final nested-limit/readiness additions; final root regression repeats the combined gate.

2. `bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-catalog.service.test.ts test/unit/server/lilka/modules/messages/domain/services/system1-only-execution-sequence.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/advisor-executor.adapter.test.ts test/unit/server/lilka/modules/cognitive-runtime/system1-only-boundaries.test.ts`

   44 passed, 0 failed, 160 assertions, 5 files (2.25s). Log `/tmp/lilka-composition-nested-e2e4.log`. Includes persisted A→B→decision→B→A, default leaf behavior, zero hidden generation boundary regressions, and precise missing-key readiness.

3. Bounded advisor/child tests: 38 passed, 0 failed, 129 assertions (`/tmp/lilka-composition-limits-tests.log`); deliberate four-call addition: 10 passed, 0 failed, 39 assertions (`/tmp/lilka-composition-iteration.log`). Initial focused seed/persistence/update gate: 22 passed, 0 failed, 70 assertions (`/tmp/lilka-composition-targeted.log`).

4. Focused Biome passes after final formatting (`/tmp/lilka-composition-format-final2.log`). Typecheck of this runtime code has no remaining errors; at last run `/tmp/lilka-composition-typecheck6.log` the only error was a T5 in-progress `ConversationProcessingPanel` input type. Root owns the final full typecheck/build gate.

## Actual engine validation and measurements

Command: `LILKA_COMPOSITION_REAL_LMSTUDIO=1 LILKA_COGNITIVE_LMSTUDIO_MODEL=qwen/qwen3-4b bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts`.

Result: 4 passed, 0 failed, 34 assertions in 45.36s; `/tmp/lilka-composition-real-seeds3.log`. Model was actually loaded through LM Studio (`qwen/qwen3-4b`, context 16,384, reported 2.50 GB) and served on local port 1234. Isolated temporary projects/database/conversations were used. This ran before the final nested-boundary additions; the later deterministic nested test is not claimed as a real-model evaluation.

| Actual run | Wall time | Jev fixture calls | Delegations |
| --- | ---: | ---: | ---: |
| System 1 only, trivial | 104 ms | 1 | 0 |
| System 1 first, trivial | 80 ms | 1 | 0 |
| System 2 first, trivial, actual LM | 5,105 ms | 0 | 0 |
| System 2 only, trivial, actual LM | 5,185 ms | 0 | 0 |
| Generative principal consults decision and resumes | 19,792 ms | 1 | 1 |
| Decision principal consults actual LM and resumes | 10,249 ms | 4 | 1 |
| Edited only seed, generative primary | 3,298 ms | 0 | 0 |

The LM responses and tool-call/resume were real. Jev responses in this command were synthetic HTTP fixtures with the documented wire shape, not actual Jev behavior. `generativeFixtureCalls: 0` in that log means the synthetic generative server was unused, not that actual LM made zero requests. The corresponding deterministic run measured exactly 1 generative request for trivial/edited generation, 2 for generation→decision→generation, and 1 for decision→generation→decision; those counts are fixture control assertions, not measured actual-provider accounting. Latencies are one controlled run on a shared development machine, not a performance guarantee; provider token/cost accounting was not separately benchmarked here.

Real Jev remains BLOCKED by missing provider/environment credentials. Root verified persisted provider, environment and available vault metadata, and added a separate opt-in real test which fails clearly before network when absent. This evidence validates protocol mapping and deterministic execution controls only. Root owns the separate real Kiro/Cursor ACP evidence. No actual Jev behavior or complete end-to-end four-engine validation is claimed.

## Main implementation paths

- Shared: `shared/types/cognitive-policy.ts`, `shared/types/operational-result.ts` (UI schema addition shared ownership).
- Cognitive: `domain/services/{execution-strategy,cognitive-policy,legacy-composition,operational-decision-result}.ts`, `domain/types/decision.types.ts`, `application/services/{cognitive-engine-catalog,decision-telemetry,decision-orchestrator,cognitive-runtime-turn-coordinator}.service.ts`, runtime state builder, `outbound/adapters/jev-decision-model.adapter.ts`, `outbound/seed/cognitive-policy-migration.seed.ts`.
- Agents: create/update mutation normalization; `outbound/seed/agent-composition-seed.service.ts`, AgentsModule and AgentRouter.
- Existing message flow: `agent-execution-sequence.ts`; `ai.adapter.ts`, `acp-stream.adapter.ts`, `agent.adapter.ts`, `knowledge-context.adapter.ts`, `cognitive-execution-model.ts`; generation use cases. Child boundary files also contain root T2 edits and must be staged jointly or by precise hunks.
- Auxiliary additions: `advisor-boundary.ts`, `advisor-executor.adapter.ts`, `subagent-executor.adapter.ts`, `ai.contract.ts`, `subagent-executor.contract.ts` and cited tests.

The workspace was already dirty. No files were staged or committed by this worker. Root coordinates baseline-preserving task commits and final independent verification.
