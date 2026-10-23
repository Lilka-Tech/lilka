# PERF49 — WebSocket graceful shutdown

Observed failure: Fastify propagates the same late-added `preClose` hook to existing plugins. Calling the old subscriptions close function repeatedly closed the same WebSocketServer repeatedly. The second close rejected with `The server is not running`. Nest disposal consequently failed before `onApplicationShutdown` hooks. Supervisor process cleanup alone did not prove those hooks executed.

The negative real Nest/Fastify test is preserved in `before.log` and `local-subscriptions-shutdown.before.ts.txt`; H01 artifacts: `/private/tmp/lilka-quality-RZbqJz/artifacts`. It failed before the implementation with the same installed `ws` stack.

`local-subscriptions.ts` now caches the close promise synchronously before side effects. It fences new sessions, terminates sockets and awaits both the real WebSocketServer callback and all outstanding session settlements. Already-disconnected clients remain tracked while their work or send callbacks remain outstanding. A genuine close error is propagated; there is no blanket suppression of the installed ws error.

`BoundedWsSession.settled` settles only when the socket is closed, all owners have settled and all actual send callbacks have returned. Iterator-return failures become one fixed `WS_SUBSCRIPTION_CLEANUP_FAILED` descriptor after ownership settles. The outer adapter retains only the first fixed failure descriptor, rather than indefinitely retaining failed sessions or arbitrary error payloads. Expected disconnect/next fences are not classified as cleanup failures.

Focused final validation: 7 tests, 32 assertions, no failures; `/private/tmp/lilka-quality-ypIcBv/artifacts`. Command:

```
bun --no-env-file test/harness/desktop/runner/run-isolated-tests.mjs test/harness/desktop/scenarios/agents/local-subscriptions-shutdown.test.ts test/harness/desktop/scenarios/agents/transport-ws.test.ts
```

Coverage includes actual root/nested Fastify hooks with real Nest.close, exactly one application-shutdown sentinel; an already-disconnected actual tRPC subscription with held next and finalizer; same close-promise identity; actual close callback error propagation; iterator-return rejection with ownership held until settlement; actual driver send callback held after socket close; and transport overflow termination. Tests do not force-release work, introduce a timeout that abandons SQL, or substitute isolated coverage for packaged validation.

A test-development run was interrupted after a direct fixture owner omitted its normal middleware handler-settled signal. The fixture was corrected to supply that real lifecycle boundary; the final run above passed. No product change was justified by that fixture omission.

## Packaged V24 verification

The actual packaged V24 physical-FULL campaign passed; evidence is preserved in `../candidate-v24-physical-full-positive/`. Source fingerprint: `306fe98e632e906a421426da747be8e58aee4ec006ccf234a836d68e95fe39d8`. The archived backend tail records `Cronjobs stopped` and `Idle timers stopped` during shutdown and contains neither `Error happened during shutdown` nor `The server is not running`. This closes the concrete disposal failure seen in the negative V20/V22 logs.

`packaged-report.json` records SIGTERM cleanup with 17 owned processes and zero remaining. That external ownership result alone does not establish that every native or application shutdown hook ran; the concrete application evidence here is the archived hook logs plus absence of the prior WS disposal failure. Isolated Nest tests separately verify the exactly-once sentinel and held-work settlement.

CI159 was started by the root after this packaged pass. Its outcome is pending here; the earlier V22 CI158 result (800 passing tests) is antecedent evidence and does not validate V24 inputs. No source, test, harness or config files were changed while CI159 ran.
