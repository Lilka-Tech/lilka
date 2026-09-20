# T36 — memory writer browser smoke

**PASS**, 2026-09-19. Firefox headless exercised the real Client → tRPC Agent update → SQLite repository → API readback → page reload. This smoke validates configuration and presentation only. It makes no model inference, memory-effect, paid-provider or runtime-execution claim.

## Environment and reproduction

- Clean source: `/tmp/lilka-cognitive-contract-fix`, after T35 and the stable T36 refactor were copied. The original developer server/database were not used.
- Temporary fixture: `.cognitive-writer-browser-server.ts`, derived from `test/e2e/lilka/cognitive-runtime/real-browser-server.ts`. Only its LM Studio preflight was replaced by explicit fixture model metadata (`Writer policy configuration fixture (no inference)`, non-serving `http://127.0.0.1:1/v1`); initial policy has a generative loop and absent memory_write. Actual Nest modules, provider/model/Agent creation, tRPC and SQLite repositories were retained. The script was removed after cleanup; retained copy: `output/playwright/cognitive-memory-writer-server.ts`.
- Frontend `127.0.0.1:5188`, backend `127.0.0.1:52038`, owned PID `85142`, isolated runtime/cache/workspace. Metadata: `output/playwright/cognitive-memory-writer-server.json`.
- Agent `878d9a55-c4a5-4585-bcc1-bb5b80724f81`, project `e4e82d4f-bf6b-46a6-8f51-0a7623d6ae3b`. IDs are fixture identities, not reusable production values.
- SQLite is the actual in-memory test database (`test/shared/lilka-sqlite-test-db.ts`). Reload below means browser reload within one backend lifetime. This is not cross-process/disk-migration validation.
- Playwright CLI ran outside the repository in `/tmp`, session `cognitive-writer`, Firefox headless, using the installed skill wrapper. `npx` prerequisite verified.

```sh
# In the clean checkout, place the retained helper at the root temporarily.
bun .cognitive-writer-browser-server.ts

# In /tmp; use the generated metadata for current IDs.
/Users/caleul/.codex/skills/playwright/scripts/playwright_cli.sh \
  --session cognitive-writer open \
  'http://127.0.0.1:5188/projects/<projectId>/harness/workshop/agents/<agentId>/identity' \
  --browser firefox

# Each state was changed through the visible form, never through an update API script.
# Readback uses the real query endpoint and asserts exact state.
python3 /tmp/lilka-cognitive-writer-readback.py dedicated
python3 /tmp/lilka-cognitive-writer-readback.py empty
python3 /tmp/lilka-cognitive-writer-readback.py restored
python3 /tmp/lilka-cognitive-writer-readback.py disabled
python3 /tmp/lilka-cognitive-writer-readback.py reenabled
```

The retained readback script is `output/playwright/cognitive-memory-writer-readback.py`. Update its metadata/output paths when reproducing elsewhere. All writes came from the Client controls and their ordinary autosave. API calls in the script are read-only.

## Observed states

| State | Browser and saved result | Artifacts under output/playwright |
| --- | --- | --- |
| Absent | “Use loop and tool argument flow”; ordinary controller explanation and fully closed arguments/permissions help; no writer fallback/timeout controls | `cognitive-memory-writer-absent.png`, `cognitive-memory-writer-initial-agent.json` |
| Dedicated | Selecting the model created only memory_write with that exact model ref and no fallback; reload retained the selection and writer explanation | `cognitive-memory-writer-dedicated.png`, `cognitive-memory-writer-dedicated.json`, `cognitive-memory-writer-dedicated-reload.yml` |
| Explicit empty | Selecting “No writer for open arguments” saved `engines: []`; reload retained the choice and clearly stated fully supplied closed arguments remain possible | `cognitive-memory-writer-empty.png`, `cognitive-memory-writer-empty.json` |
| Restored absent | Selecting “Use loop and tool argument flow” removed the memory_write key; complete saved policy equals the initial policy; reload confirmed absent-route value and no ineffective limits | `cognitive-memory-writer-restored.png`, `cognitive-memory-writer-restored.json`, `cognitive-memory-writer-restored-reload.txt` |
| Disabled writes | With a dedicated writer configured, selecting disabled saved only `memory.writeMode: disabled`; reload retained the engine but summary said writes disabled, including fully closed writes | `cognitive-memory-writer-disabled.png`, `cognitive-memory-writer-disabled.json`, `cognitive-memory-writer-disabled-reload.yml` |
| Re-enabled writes | Selecting tools again restored the exact dedicated policy; subsequent reload retained the engine and removed disabled summary | `cognitive-memory-writer-reenabled.json` |

`cognitive-memory-writer-payload-check.txt` records eight aggregate assertions: exact restoration to initial policy, exact dedicated engine and route keys, empty changes only engines, disabled changes only writeMode, re-enabled equals dedicated, and original legacy model/execution sequence remain unchanged. Individual readbacks also assert controller, scopes, denied engines, children, timeout, retries and fallback values.

All screenshots were captured from the actual writer section; the disabled screenshot was visually inspected. The clean check/build passed after the refactor without baseline changes (`/tmp/lilka-cognitive-t36-clean-check-final.log`, `/tmp/lilka-cognitive-t36-clean-build-final.log`). DOM 21 tests/146 assertions remained green. The refactor removed the new critical RouteEditor finding without adding a helper finding.

Automation required refreshed element refs after reload. One preliminary re-enable readback still saw disabled before the UI action was successfully issued; the explicit visible selection and repeat readback/reload passed. This was not counted as a product regression or as a passing mutation attempt. No product regression appeared in the completed smoke.

## Cleanup

The named Playwright session `cognitive-writer` was closed. PID85142 was verified as exactly `bun .cognitive-writer-browser-server.ts` before receiving SIGTERM. The temporary clean-root helper was deleted. Subsequent readback found no PID85142 and no listeners on5188/52038. No other browser, server, LM Studio or model process was stopped.
