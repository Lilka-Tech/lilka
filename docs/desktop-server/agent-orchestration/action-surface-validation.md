# Action Surface validation — September 30, 2026

This evidence covers the production runtime and the optional System 1 content
producer. A passing model fixture is not a claim about checkpoint quality.

| Boundary | Evidence | Result |
| --- | --- | --- |
| Frontend → API → SQLite → runtime → executor → stream → reloaded UI | Chat Playwright suites: `system-one-chat`, `configurable-system-one-loop`, `action-surface-system-two` | 13 passed |
| Full messages runtime, engines, providers, ACP and real local checkpoint | `bun test test/unit/server/lilka/modules/messages test/integration/server/lilka/messages` with Laya live | 784 passed, 1 platform skip, 14 failed |
| Optional generator configuration/persistence, cost and UI | Isolated staged-tree agent-generation, cost and UI checks | 24 passed |
| Providers, bounded generation, permission guards, S1 and real focused flows | Final focused provider/S1/Laya/stdio checks | 65 passed |
| Runtime APIs and frontend contracts | `bun run generate:ci`; no generated contract drift | Passed |
| Static types and runtime policy | `bun run typecheck`, `bun run check:runtime-policy` | Passed |
| Production build | `LILKA_TEST_MAX_RSS_MIB=4096 bun run test:bounded -- bun run build` | Passed |
| Changed source formatting/lint | Biome with `src/infrastructure/repo/biome.json` | No errors; existing warnings remain |

## Real Laya and MCP

The installed MLX checkpoint was loaded through the existing local Python sidecar
at `127.0.0.1:1235`. Four focused tests performed actual inference without
substituting decision responses: filesystem observation/navigation/read, mandatory
tool discovery and execution, skill discovery/selection/read, and selection of a
delegated generation action. A fifth test launched the ACP MCP stdio process,
checked tool-list updates and executed the selected action with fixed targets.
All five passed in the latest full message-suite run.

No local generative model was running at `127.0.0.1:1234`. The content producer
therefore uses a declared SDK model fixture through the actual `AiAdapter` schema
and execution flow. Browser model transports are deterministic fixtures; NestJS,
SQLite, runtime, authorized executor, streaming and the UI are real.

The broad existing real-checkpoint corpus remains checked in and runnable. Of
37 scenarios, the latest full suite passed 23 and failed 14. These failures concern
generic exploration, nested basenames without an explicit path, metadata selection
and Portuguese interpretation. An isolated comparison offered exactly
`read:package.json` and `blocked`: the checkpoint refused the Portuguese request
and executed the English equivalent. Availability of an action does not establish
that the checkpoint reliably chooses it. No test gate was added to hide failures. Choice reliability varies between runs;
one intermediate delegated-generation run repeated the action instead of selecting
its result. Later focused and final full runs passed that case, which establishes
the cycle without establishing general checkpoint reliability.

## Regressions corrected during actual validation

- Removed repeated same-query discovery after a capability has been disclosed.
  Invalidated tool/MCP capabilities require rediscovery before they can return.
- Removed provider-return navigation when no alternative enabled provider exists.
- Canonicalized filesystem paths and observations on macOS.
- Materialized named in-workspace targets and current directory listings, with
  bounded discovery and inspection only when additional operations are available.
- Suppressed satisfied read-only effects, while invalidating their cache after a
  mutation so subsequent reads remain available.
- Revalidated cancellation, tool existence and authorization before invoking a
  configured generator; validated declared fields and fixed targets afterwards.
- Preserved fully materialized choices when a configured generator can also fill
  optional fields; delegation does not force content generation.
- Exposed empty-budget failures as visible text with `step_limit`, instead of an
  empty assistant message.
- Corrected delegated availability in capability tooltips and synchronized the
  selector when the saved generator changes or is removed.

## Independent preexisting failure

The comprehensive snapshot/portable live projection suite still has a projection
failure. The same suite in an isolated checkout of the pre-pivot commit
`b9a89360f` passed 24 tests and failed one at `agency_entity.description`; in the
current checkout it failed later at `step_entity.name`. Repeated HEAD baseline
runs reproduced the earlier failure. Snapshot refresh implementation was not
changed by this work. Generator-specific persistence and cost checks pass.

The staged Git tree was exported and validated independently of unrelated model
changes remaining in the shared checkout. Its typecheck, 24 API/UI tests and full
message suite produced the final results above.

## Scope of proof

These checks establish the Action Surface architecture and the tested product
cycles, including optional delegation. They do not establish general Laya
checkpoint accuracy, a live System 2 vendor execution, cloud CI, deploy, or control
over the internal capabilities of an external ACP engine.
