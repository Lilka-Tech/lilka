# T2 — configured auxiliary boundary evidence

Status: implementation verified on targeted deterministic paths and actual Kiro; integrated verification remains in progress. Actual Cursor inference is blocked by repeated timeouts. No actual Jev claim.

The existing advisor permission now stores a versioned binding: purpose, expected input/output, consultation or responsibility transfer, shared context, tool allowlist and call/depth/time/output limits. Missing policy uses restrictive defaults. Runtime intersects caller and recipient capability/context and requires the persisted target binding before lifting a decision caller's generation prohibition for that auxiliary only. Parent scope resumes afterward. Explicit successful transfer stops the caller; consultation returns the result to the caller.

Portable project snapshots include the advisor dependency closure, require project scope for newly included helpers, serialize target references and remap them on import. Portable agent documents retain bindings. Private or foreign dependencies fail explicitly. Reimport does not duplicate agents.

## Reproducible checks

- `bun test test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/advisor-executor.adapter.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/closed-child-tools.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-child-execution.test.ts`: focused boundary and existing execution tests; aggregate/nested refinements receive a final rerun.
- `bun test test/unit/server/lilka/modules/projects test/unit/server/lilka/modules/harness/portable-configuration-projection.test.ts test/unit/server/lilka/modules/harness/portable-resource-codecs.test.ts test/unit/server/lilka/modules/harness/portable-cognitive-policy.test.ts test/unit/server/shared/schemas/project-snapshot.schema.test.ts`: **181 passed, 0 failed**, 9700 assertions (`/tmp/lilka-advisor-portability2.log`).
- `bun test test/unit/server/lilka/modules/projects/project-snapshot-advisor-bindings.test.ts`: **1 passed, 0 failed**, 3 assertions; actual use-case export-reference import/reimport mapping, isolated repositories (`/tmp/lilka-advisor-roundtrip.log`).
- `LILKA_COGNITIVE_REAL_ENGINES=1 bun test test/integration/server/lilka/composition/real-advisor-acp.integration.test.ts`: actual ACP process, isolated SQLite persisted configuration and reload. **Kiro 2.16.1 passed**, 5220ms, 1 delegation, 1 ACP invocation, 0 decision requests and 0 synthetic model requests. Original token returned exactly, context captured, no tool calls, caller retains control (`/tmp/lilka-composition-real-acp2.log`).
- Same command, Cursor: authenticated executable starts but no final response within configured 60000ms (62889ms total); timeout propagates and process is canceled. Independent direct real-engine prerequisite also timed out (`/tmp/lilka-composition-cursor-prerequisite.log`). **Blocked, not a passing integration.**

## Limits

ACP auxiliary execution uses a temporary isolated workspace, no inherited history, tools, MCPs, project files or secret context. ACP tool access is explicitly unsupported through this binding and produces a capability error. Output uses a conservative byte ceiling because ACP exposes no equivalent hard output-token budget; process-internal reasoning token counts are not claimed. SDK providers use their native output-token limit. Provider/model configuration is never silently substituted.

The live-provider fixture is unused boot infrastructure for this ACP test; assertions require both HTTP request counters to remain zero. No personal production memory or instructions were mutated.
