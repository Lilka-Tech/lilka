# SC21 six literal crash boundaries

Root opt-in integration only:

```js
import { verifyCrashMatrix } from '../scenarios/crash-matrix.mjs';
quality.crashMatrix = await verifyCrashMatrix(context, fixture => extraFixtures.push(fixture));
```

The scenario uses six `restartApp({ termination: 'kill-owned' })` calls. The desktop runner owns PID/start-identity checks, literal SIGKILL and process-ledger evidence. Scenario marks name each boundary before restart. Use a dedicated campaign with room for six restarts under the outer eight-restart limit. No app is launched here, no database/journal is changed, and no private dispatcher or product test hook is used.

| Point | Observable boundary before SIGKILL | Expected fixture effect |
|---|---|---|
|1|HTTP accepted, barrier before first content|0|
|2|Exact narrative prefix committed to journal; HTTP stream held|0|
|3|Normal run_shell child held before effect; tool intent committed|0|
|4|Atomic counter1 committed; child held before stdout/tool ACK|1|
|5|Tool result committed; next model HTTP request held after validating ACK in tool context|1|
|6|UI navigated to about:blank before final response release; SQLite final completed before SIGKILL|0|

Each case creates an independent fixture project/conversation through `seedQualitySmoke`. For tool cases the normal `queryTools` catalog must expose exactly one `run_shell`; normal `updateAgent` assigns that selected permission. Model calls `execute_tool` with `{name:'run_shell',args:{command,cwd,timeoutMs}}` from the existing shell tool contract. Unsupported API/tool context fails explicitly. No tool implementation is replaced.

The command invokes the fixture `.mjs` with an absolute Bun/Node runtime in the private workspace. Its HTTP control server binds only127.0.0.1, uses a random48-hex nonce, validates stage/PID and caps events16. Only the orchestrator may release held responses; no HTTP release command exists. The effect is an exclusive `wx` claim and atomic temp-file rename of a local counter. A second script invocation fails instead of repeating the effect; the scenario independently rejects a second started event. It does not touch an external system.

Independent readonly SQLite checks validate one original run, exact prefix, batch SHA256/part ranges, unchanged batch IDs/digests and canonical assistant identity for the completed case. Interrupted runs require explicit `runtime_restart`, resend eligibility and failed canonical prefix when journal parts exist; no assistant is invented for an entirely empty journal. Cases3/4 require one durable tool intent with no result; case5 requires one result. Case4's reported `uncertain-no-durable-tool-ack` is an oracle classification of the durable receipt gap, not a claim that the product exposed a separate tool-uncertainty control. Its fixture counter proves the effect actually happened once.

After each restart the recovered conversation is opened normally. For1.5seconds the oracle rejects extra HTTP requests, run redispatch, a second script start or changed effect count. Provider fixture expected outcomes also distinguish completed initial tool calls from interrupted streams. Interrupted tails must never persist. Point6 requires the existing completed assistant ID and lifecycle to survive unchanged despite its UI acknowledgement being unobserved.

`crash-matrix.json` persists running/per-case/failed/passed evidence; it is passed only after all six cases and restarts. The outer runner registers every HTTP/effect fixture for failure cleanup. Per-case fixtures close after acceptance. Unit/contract tests exercise real local subprocesses, literal fixture SIGKILL before/after the atomic effect, duplicate-effect refusal and negative journal/redispatch oracles. They do not establish packaged crash acceptance.

## Explicit lane revision after the V10 diagnostic

V10 passed crash points1/2, then point3 never reached the shell effect script. Independent private H01 diagnostics showed that the actual BunPty path fails with `PTY spawn failed`; a direct nested sandbox probe also exited71 with `sandbox_apply: Operation not permitted`. The packaged artifact did not preserve the precise tool-result body, so those probes establish runner limitations without claiming which error occurred first in that run.

The current dedicated `crash-matrix-manifest.json` declares HTTP points1/2/6 and ACP stdio points3/4/5. ACP cases seed only a normal ACP provider/agent/conversation, with no unused HTTP fixture/model. The fixture emits real ACP tool_call/tool_call_update notifications, spawns a SHA256-pinned script through argv without a shell, and waits for an actual private effect/barrier. A complete effect must emit the expected ACK. The script path is revalidated in the child against the private H01 root; metadata and output are bounded. Cancellation/watchdog stop the direct script child. Before SIGKILL the scenario requires observing its PID among the supervisor-owned resource sample. These cases test real protocol/journal/owned-child effects, not the product's native shell/PTY implementation.

For ACP cases the oracle requires exactly one session/prompt and one globally admitted turn, no protocol/control error, unchanged journal identities/digests across restart, the expected0/1 effect count and exactly one effect-script start. HTTP request-count assertions apply only to HTTP cases. A second effect invocation fails its exclusive claim. Native shell/PTY with the product sandbox remains an explicit gate on a compatible isolated runner; neither the OS policy nor product isolation is relaxed.
