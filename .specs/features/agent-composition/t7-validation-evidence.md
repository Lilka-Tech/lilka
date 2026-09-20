# T7 — integrated validation evidence

Status: implemented controls have passing bounded gates; complete delivery remains blocked on actual Jev credentials and actual Cursor inference. No global no-regressions claim.

## Deterministic and build evidence

- `bun run typecheck`: PASS (`/tmp/lilka-composition-typecheck-last.log`); an intermediate final-guard type error was fixed before the independent final typecheck recorded in `validation.md`.
- `bunx vite build --config src/client/lilka/vite.config.ts`: PASS,3.15s (`/tmp/lilka-composition-build-close.log`). Existing large-bundle warning remains.
- Regression command below: **755 passed,1 skipped,0 failed**,2610 assertions across182 files,48.34s (`/tmp/lilka-composition-regression-final.log`). Skip is the existing packaged-native-launcher check without a packaged runtime, not a simulated pass.
- Project portability regression:181passed/0failed; dedicated advisor remapping+reimport:1passed/0failed. Scope, reference and existing permission checks retained.
- Nested activity bridge plus persisted four-seed fixture:11passed/0failed,55 assertions (`/tmp/lilka-nested-activity2.log`). Verifies nested caller/recipient,input,shared context,result and control owner. Provider raw data cannot forge the private runtime event marker.
- ACP protocol permissions:60passed/0failed,211 assertions (`/tmp/lilka-acp-boundary.log`). An actual scripted ACP permission request with allow_once/allow_always is denied under the explicit bounded-auxiliary policy; no native fs/terminal capability is advertised. Existing ordinary ACP behavior remains covered.
- Remaining focused and fresh independent gates are recorded in `validation.md`, `t1-t6-runtime-evidence.md`, `t3-t4-evidence.md`, and `t5-ui-evidence.md`. Counts overlap and must not be summed.

Regression command:

```sh
bun run test:bounded -- bun test test/unit/server/lilka/modules/memories test/unit/server/lilka/modules/knowledge-labs test/unit/server/lilka/modules/tools test/unit/server/lilka/modules/tool-call-permissions test/unit/server/lilka/modules/improvements test/unit/server/lilka/modules/agencies test/unit/server/lilka/modules/messages/domain/services test/unit/server/lilka/modules/messages/outbound/adapters/advisor-executor.adapter.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/closed-child-tools.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-child-execution.test.ts test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream.mapper.test.ts
```

## Actual engines, persistence and overhead

| Boundary | Evidence | Result |
| --- | --- | --- |
| LM Studio primary/auxiliary | Four seed cases use qwen/qwen3-4b; decision side explicitly synthetic protocol fixture; trivial turns do not delegate | PASS; metrics per case in T1/T6 evidence |
| LM Studio process writer | Exact seed writing instructions,2actual delegations,2controlled Jev requests; memory and instruction proposals reviewed/applied and effective isolated targets read back | PASS;9.831s,2154input/561output tokens;17assertions |
| Kiro2.16.1 auxiliary after native-permission denial fix | Persisted binding reloaded; fresh marker returned exactly; caller resumes; zero fixture-model/Jev calls | PASS;6.690s,1delegation,1actualACP call;10assertions (`/tmp/lilka-composition-final-kiro.log`) |
| Cursor ACP | Executable/auth verified, but bounded auxiliary and independent direct prerequisite each exceeded60s | BLOCKED; not counted as integration success |
| Jev | Provider row has no key; no TYPESAFE_API_KEY in authorized environment or relevant configured vault item | BLOCKED; no actual inference claim |
| Operational ai-memory2.0.3 | Isolated actual create/read/reopen/query/update/retry/conflict checks; proposal target uses real project store | PASS; evidence in processing and memory integration files |
| Firefox UI | Install/edit/reload auxiliary, inactive agency, explicit zero-call manual readiness failure | PASS; automated smoke, not human UAT |

Opted-in actual Jev suite is ready at `test/integration/server/lilka/composition/real-jev-decisions.integration.test.ts`. It uses the production adapter, does not patch fetch and installs no synthetic transport. Running `LILKA_COMPOSITION_REAL_JEV=1 bun test test/integration/server/lilka/composition/real-jev-decisions.integration.test.ts` fails clearly before network when the credential is absent (`/tmp/lilka-composition-real-jev-blocked.log`). Once configured it evaluates independent subjects, brainstorm, contextual complaint and malicious/insufficient evidence. It must actually pass before Jev semantics can be marked validated.

## Material limitations

- Automatic conversation-end triggers remain suppressed when the source executes inside the decision-only boundary. This is exposed in UI and documentation, not removed by silently widening queued authorization.
- ACP auxiliary tools are unsupported and explicitly denied. Native output-token budgeting is unavailable in ACP; a conservative byte ceiling cancels output instead. Unreported provider token usage is shown as unreported, never zero.
- Changed context/policy marks an old pending proposal for reconciliation and blocks Apply. No automatic rewrite of previously reviewed content occurs. The UI explains the block and retains Reject.
- Deterministic tests establish control, scope, idempotency and persistence. They do not establish real Jev semantic accuracy. Existing personal production memory/instructions were not modified.
- The working tree had substantial unrelated changes at task start; those were preserved. No broad reset, stash, production deployment or external message was performed.

## Final independent verdict

`validation.md` records **FAIL for complete delivery**, with 18 PASS and 3 PARTIAL criteria. The final independent full gate passed 156 tests with 8 explicit provider opt-in skips and no failures; the quick gate passed 382 tests. All five behavioral mutations were killed in an isolated copy, with the original source/test hash and Git porcelain unchanged. `validate_state.py agent-composition` rejected closure as expected. Actual Jev and Cursor remain open, rather than being labelled successful through fixtures or authentication checks.
