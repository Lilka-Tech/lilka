# T36 — memory writer states

Completed in 6641d4ce0; clean check/build and real browser/API/reload passed (final closure below). Five-file manifest: `/tmp/lilka-cognitive-memory-writer-ui-files.txt`. The UI slice changes no production backend or quality baseline. Root recorded task status and committed the exact validated source. Concurrent T35 `components.compaction.focus.help` translations preserved.

The editor now shows absent memory_write as the ordinary configured loop/tool-argument flow, distinguishes an explicitly empty writer route and a dedicated engine, and explains that globally disabled managed writes take precedence without erasing the writer configuration. Fully supplied closed arguments need no writer, and permissions/schema validation still apply. Selecting the ordinary flow deletes the route key, instead of serializing an empty route. Absent/empty routes do not display ineffective writer limits and fallback controls.

## Commands and outcomes

- RED: `bun run test:bounded -- bun test test/unit/client/lilka/features/console/views/AgentsView/cognitive-policy-editor.dom.test.tsx` — 14 pass, 7 fail, 89 assertions. `/tmp/lilka-cognitive-memory-writer-ui-red.log`.
- GREEN same command — 21 pass, 0 fail, 146 assertions. `/tmp/lilka-cognitive-memory-writer-ui-green.log`.
- `bun run test:bounded -- bun test test/unit/client/lilka/features/console/views/AgentsView/config-tab-cognitive.dom.test.tsx` — 3 pass, 0 fail, 21 assertions. `/tmp/lilka-cognitive-memory-writer-ui-config.log`.
- `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime/memory-write-routing.test.ts test/unit/server/lilka/modules/cognitive-runtime/cognitive-memory-write-tools.test.ts test/unit/server/lilka/modules/cognitive-runtime/cognitive-memory-writer-validation.test.ts` — 28 pass, 0 fail, 88 assertions. `/tmp/lilka-cognitive-memory-writer-ui-routing.log`.
- `bunx biome check --config-path src/infrastructure/repo/biome.json` over exactly five manifest files — pass, no fixes. `/tmp/lilka-cognitive-memory-writer-ui-biome.log`.
- `git diff --check` over exactly five files — pass.
- `python3 .cursor/skills/tlc-spec-driven/scripts/validate_tasks.py cognitive-runtime` — 0 errors, existing T32 granularity warning.
- `bunx tsc --noEmit --incremental false` — exit2; three TS2367 errors in concurrent non-owned `scoped-memory-mcp-gateway.service.ts:170,226,231` (INVESTIGATIVE versus OPERATIONAL enum narrowing), no T36 diagnostics. `/tmp/lilka-cognitive-memory-writer-ui-tsc.log`. Root explicitly instructed preserving this unrelated real-tree WIP and validating the isolated clean integration instead. This earlier live-tree failure is historical; subsequent clean check/build passed as recorded below.

## Spec-derived coverage and reverse mapping

All new tests map to T36 done-when criteria and CRU-05/17/25. No existing assertions removed or weakened, no skips introduced. DOM payload assertions compare the entire policy, not only callbacks, preserving unrelated fields and proving no write on inspection.

| Criterion | Exact evidence | Expected outcome / necessity |
| --- | --- | --- |
| Absent writer describes normal flow for both controller kinds | `test/unit/client/lilka/features/console/views/AgentsView/cognitive-policy-editor.dom.test.tsx:263` `expect(primary?.value).toBe('controller')`; :265–272 assert authored/closed argument explanation and no fabricated failure/limits | The two controller parameter cases prove accurate defaults without an implicit engine or fallback. |
| Dedicated writer and explicit empty route remain distinct | same file :282 `expect(changes.at(-1)).toEqual({ ...initial, preset: undefined, routes: { ...initial.routes, memory_write: dedicated } })`; :286 compares identical full policy with `engines: []` | Exact route payloads reflect the three-state contract and preserve other fields. |
| Restore absence without restarting preset | same file :291 full-policy equality; :292 `expect(Object.hasOwn(changes.at(-1)?.routes ?? {}, 'memory_write')).toBe(false)`; :293 JSON excludes key | The persisted form payload actually removes memory_write instead of leaving undefined/empty confusion. |
| Closed arguments remain legal; global disable takes precedence | same file :268–269 text asserts closed arguments/permissions; :309–316 disable/restore summary and full policy equality in three states | None of the writer states circumvents disable or silently loses settings. |
| en/pt/es labels and restore choice are available | same file :329 `expect(container.querySelector('option[value="controller"]')?.textContent).toBe(absent)`; :333–336 translated disable/closed messages and no English fallback | Both localized cases prove readable UI states, not raw keys. English covered by preceding cases. |
| Runtime semantics retained | `test/unit/server/lilka/modules/cognitive-runtime/memory-write-routing.test.ts:27` missing-route undefined; :37 closed undefined; :42–46 disabled/empty errors; `cognitive-memory-write-tools.test.ts:123` tool identity, :131 exact closed result, :133–137 disabled/empty reject with no model/persistence | Existing routing and actual SDK-wrapper tests ground UI statements in runtime behavior. |

All T36-specific functional criteria are covered. Whole-project clean check/build subsequently passed in isolation; the historical concurrent gateway WIP was preserved.

Final closure: all five source files were copied to the clean f78a7db23 checkout. Clean full check `/tmp/lilka-cognitive-t36-clean-check-final.log` and build `/tmp/lilka-cognitive-t36-clean-build-final.log` both exit 0. The introduced RouteEditor critical finding was removed by separating internal controls; no baseline changed. `t36-writer-browser.md` records the subsequent real Client/API/SQLite/reload smoke and cleanup. The concurrently added unrelated `chat.workspace.local.*` translations were preserved in REAL and excluded from this commit using validated clean blobs.
