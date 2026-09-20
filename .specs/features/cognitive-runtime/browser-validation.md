# Cognitive Runtime — isolated browser validation

Status: **executed**, 2026-09-19. Scope: actual Client → tRPC → SQLite repositories → Cognitive Runtime → LM Studio → SSE → message/journal → Client. This is complementary to the runtime integration, finite-tool, memory, Knowledge, subagent and Agency suites; it does not replace them.

## Environment and reproduction

- Working copy: `/tmp/lilka-cognitive-policy-integration`, copied source with the repository's installed dependencies. No developer database, paid API or inference mock was used.
- Real model: `qwen/qwen3-4b`, Q4_K_M, served as `lilka-cognitive-qwen3-4b`, context 16384, LM Studio on `127.0.0.1:1234/v1`.
- Browser: Playwright CLI, Firefox 156, headless. Browser revision 1549 was installed through the skill wrapper. The CLI must run outside this repository's package directory because npm rejects an existing `minimatch@9>brace-expansion` override; no lockfile or npm configuration was changed.
- Isolated fixture: `test/e2e/lilka/cognitive-runtime/real-browser-server.ts`. It requires the opt-in and explicit remote model ID, validates model availability, runs the actual Nest modules and Vite, uses isolated SQLite, runtime files and workspace, and fails if its fixed isolated Vite port is occupied. Tool bootstrap and unrelated provider/model preference seeds are disabled; no inference or cognition adapter is replaced.
- Frontend: `127.0.0.1:5188`. Final backend: `127.0.0.1:60400`, PID `57818`. Final identity is saved in [server metadata](../../../output/playwright/cognitive-browser-server-final.json). The server was restarted after fixes so final evidence uses updated source. Earlier isolated backend PIDs `47011` and `57158` were stopped; no other server was stopped.
- During initial setup, Vite interpreted `port: 0` as its default `5173`; that owned process was immediately stopped before browser use and the fixture was corrected to `5188` with `strictPort: true`.

```sh
# From the working copy. The model must already be loaded; unavailable opt-in fails.
LILKA_COGNITIVE_LMSTUDIO=1 \
LILKA_COGNITIVE_LMSTUDIO_MODEL=lilka-cognitive-qwen3-4b \
bun test/e2e/lilka/cognitive-runtime/real-browser-server.ts

# Read generated URLs and IDs; backend port and resource IDs are not fixed.
cat /tmp/lilka-cognitive-browser-server.json

# From /tmp, following the installed Playwright skill:
/Users/caleul/.codex/skills/playwright/scripts/playwright_cli.sh \
  --session cognitive-runtime open '<frontend>/projects/<projectId>/harness/workshop/agents/<agentId>/identity' \
  --browser firefox
```

The browser was driven through snapshots and real controls: select `Cognitive preset`, expand `Customize operations`, edit loop timeout and fallback switches, expand `Memory and Knowledge`, use its retrieval switches, then navigate to the project chat and submit through the composer. No API call substituted for these UI mutations. Read-only HTTP queries checked `agentRouter.queryAgents`, `conversationRouter.queryConversationById` and `executionTraceRouter.listExecutionEvents`. Responses were saved as JSON under `output/playwright/`.

## Observed results

| Scenario | Actual result and evidence |
| --- | --- |
| Four presets | All four selected through the editor and read back from the API on the same Agent. S2 Only/First use generative control; S1 First/Only use closed control. Model selection presets omit unsupported confidence thresholds. New model-backed decision presets now show a 30000 ms deadline; the field remains editable. [Closed deadline screenshot](../../../output/playwright/cognitive-policy-closed-deadline.png). |
| Preset → custom → reload | S2 Only saved and reloaded; loop timeout changed to 90000 and all loop fallback triggers disabled. The API returned no preset marker, the configured model, timeout 90000 and `fallbackOn: []`. The subsequent actual model answer was `COGNITIVE_BROWSER_9F32`. [Custom editor](../../../output/playwright/cognitive-policy-custom.png), [initial conversation readback](../../../output/playwright/cognitive-browser-conversation.json). |
| Custom real generation, final source | Disabled memory and Knowledge retrieval through the UI, preserving generative loop. Actual Qwen answered exactly `COGNITIVE_FINAL_23B1`. Final conversation `bbed6f6f-45c9-4708-9965-b649f01e578e` persisted the answer and audit events; journal status completed. [Conversation](../../../output/playwright/cognitive-browser-final-conversation.json), [journal](../../../output/playwright/cognitive-browser-final-journal.json). |
| Execution → events → UI → reload | Final persisted order is skipped Knowledge, loop requested, reasoning delta, text delta, loop completed. Engine name `lilka-cognitive-qwen3-4b`, policy source and outcome render. Reload preserved content and disclosure state, with no duplicate requested/completed events. [Final reload screenshot](../../../output/playwright/cognitive-runtime-final-reloaded.png), [snapshot](../../../output/playwright/cognitive-browser-final-reloaded.txt). |
| Deliberately closed policy | Started from S1 Only, disabled retrieval through UI (therefore Custom), retained only closed routes and no generation route, then asked for a new poem. The runtime rejected `loop: unsupported`, the UI showed the named engine and explicit policy, and journal status failed. No generation operation or unconfigured fallback occurred. [Final closed screenshot](../../../output/playwright/cognitive-runtime-final-closed.png), [closed journal](../../../output/playwright/cognitive-browser-final-closed-journal.json). |
| Disabled retrieval regression | Same final closed execution had zero `memory_selection/requested` events; Knowledge was explicitly skipped with `retrieval_disabled`. This repeats the previously failing case after the backend restart. |
| Capability incompatibility | Set minimum confidence 0.8 on Qwen's closed loop. UI immediately warned that the selected engine does not report confidence and the runtime cannot invent a score. Incompatible generative choices for decision-only engines were disabled. [Confidence screenshot](../../../output/playwright/cognitive-incompatible-confidence.png), [snapshot](../../../output/playwright/cognitive-browser-incompatible.txt). |
| Legacy restore and real execution | Selected Legacy settings, API returned `cognitivePolicy: null`; original model ID and legacy execution sequence were retained. Reload and actual Qwen chat answered exactly `LEGACY_BROWSER_C418`; another reload retained the response. [Legacy policy](../../../output/playwright/cognitive-browser-policy-legacy.json), [conversation](../../../output/playwright/cognitive-browser-final-legacy-conversation.json), [screenshot](../../../output/playwright/cognitive-runtime-final-legacy.png). |

## Findings, corrections and retest

1. **Misleading activity title:** a cognition-only reply displayed the generic “Explored the code and ran checks” label. The Client now uses the existing neutral Activity label when cognitive events contain no tool execution, while retaining generated summaries and the prior tool activity layout. DOM assertion was red before the fix and green after it; browser reload confirmed the neutral title. [Red log](../../../output/playwright/cognitive-neutral-title-red.log), [green log](../../../output/playwright/cognitive-neutral-title-green.log): 16 tests, 81 assertions.
2. **Model decision deadline inherited a fast-backend value:** browser readback showed 2000 ms on a fresh model-backed closed preset. Preset expansion now uses 30000 ms for structured model inference when no timeout was configured. Explicit supplied timeouts, saved policy routes and legacy decision-backend interpretation are unchanged. [Red log](../../../output/playwright/cognitive-preset-deadline-red.log), [green log](../../../output/playwright/cognitive-preset-deadline-green.log): 15 tests, 64 assertions. The browser regenerated the preset and confirmed 30000 ms.
3. **Unnamed model audit events and persisted chronology:** initial execution displayed a model UUID and persisted completed before reasoning/text. Model routing now supplies the resolved name, and streaming persistence preserves emitted order. The final server was restarted after these changes; final JSON and screenshot above prove both corrections.
4. **Disabled memory selection still ran in the old server:** first closed browser attempt failed `memory_selection: invalid_decision` from the actual model; after disabling retrieval, the old process still performed an extra selection during tool preparation. The T25 coordinator correction removed duplicate context-selection domains. After loading the updated backend, the same disabled-retrieval closed scenario issued no memory selection and reached the intended explicit open-operation failure. Earlier evidence remains [initial memory error](../../../output/playwright/cognitive-closed-invalid-memory.png) and [earlier closed journal](../../../output/playwright/cognitive-browser-closed-journal.json).
5. **ACP regression fixture could wait on unrelated deadlines:** the wide suite exposed a timeout before an expected output from a synchronous PassThrough fake. Protocol phase evidence isolated `setImmediate` polling delays after prior abort/timeout tests; standalone case took 9 ms while the sequence approached 2000 ms. Replies now arrive on a later turn like a real subprocess, and the late-failure test only emits the failure after observing the published output, explicitly requiring `late failure` instead of accepting any committed timeout. No production deadline was increased. [Related suite](../../../output/playwright/cognitive-acp-broad-green.log): 725 passed, 0 failed, 2246 assertions, 66 files.
6. **Fixture-only gaps:** the inherited partial server lacked AppearanceBackground and GitStatus routers, producing 404s in unrelated chrome. Both actual modules were added. The final fixture also separates project workspace from its Vite cache. New instance IDs after restart made the old route temporarily invalid until navigation to the new metadata; this was not treated as a product regression.

## Limits and retained artifacts

- This browser session validates real Qwen inference and actual Client/API/runtime/event persistence boundaries, not real Jev, Kiro or Cursor inference. ACP recovery evidence here is deterministic protocol-level validation.
- Finite tool sequences, memory creation/retrieval, Knowledge use and subagent/Agency execution are validated in other dedicated scenarios; the browser marker and unsupported-poem checks must not be presented as proof of those workflows.
- SQLite persists real entities and messages across UI reloads within each isolated process. This browser fixture uses an in-memory database; process restart creates a fresh dataset. Disk migrations and cross-process configuration reload have their own integration evidence.
- The first memory decision rejection is retained as actual model behavior, not relabeled as a passing memory lifecycle test.
- Screenshots and JSON are in the ignored repository artifact directory `output/playwright/`; copy that directory from scratch when integrating this report. Local runtime paths and identifiers are isolated fixtures, not user data.
- LM Studio on 1234 remains owned by the broader real-model validation task; it was not stopped or unloaded during cleanup.

## Cleanup

At `2026-09-19T18:02:51Z`, after the coordinating agent confirmed that this browser fixture was no longer needed, the named Playwright session was closed with `playwright_cli.sh --session cognitive-runtime close` (result: `Browser 'cognitive-runtime' closed`). The owned fixture process `57818` was sent `SIGTERM` only after its command was verified as `bun test/e2e/lilka/cognitive-runtime/real-browser-server.ts`.

Readback confirmed that PID `57818` no longer existed and that ports `5188` and `60400` no longer had listeners. The LM Studio listener, PID `76037`, remained active on `127.0.0.1:1234`. No developer server, model process or other browser session was stopped. The screenshots, readback JSON and logs remain in `output/playwright/`.
