# T37 inspection repair evidence

Author repair passes its scoped checks. Independent `validation.md` remains FAIL and was not edited. User explicitly authorized continuing after iteration 3; the orchestrator owns global Build-gate reconciliation and the fresh verifier.

## Decision and implementation

Assumption: an operation's configured engine determines whether it has a System 1 request contract; the top-level controller cannot suppress contracts for compatible decision helpers. Generative-only operations have no System 1 wire contract.

The existing closed-session factory returned null for a generative controller, so System2First lost both live capability coverage and its decision-helper previews. The session service now exposes read-only authorized capability inspection independently of controller. Execution and inspection share live tool/catalog authorization, schema-bound argument resolution and proposal projection. The router reuses those facts for the existing operation planner, codec, normalizer and materializer. Closed-loop preview still captures its actual executor request. No inspection invokes inference or executes tools. The UI explicitly explains generative non-applicability, with English, Portuguese and Spanish copy.

Files are limited to the session composition, Agent inspection router, operation preview/editor types and translations, existing public seed/DOM tests, and feature artifacts. No model/runtime installer, seed policy, transport contract or authorization rule changed.

## Spec-derived test adequacy

P = `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts`.
U = `test/unit/client/lilka/features/projects/agent-runtime-editor.dom.test.tsx`.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-18/19 mixed-controller inspection | P:68 compares operation-specific contractStatus with available for every configured decision operation of the real persisted presets; P:69–71 checks neutral/wire/normalizer payloads | System2First, System1First and System1Only expose helper contracts without modifying their policies |
| S1OA-18 live argument coverage | P:72–81 exact constant sources, one authorized capability, resolved enabled/count fields, no missing input, values true and 2 | Coverage is from the connected tool schema, not an empty/static placeholder |
| S1OA-19 exact mapping | P:85 expects tool_choice/tool:record_status/tool and its exact target; P:98 expects arg:enabled/value:true and arg:count/value:2 with exact target values | An empty/all-empty mapping is distinguishable from the required result |
| S1OA-19 exact normalization | P:107 exact selection/confidence/probabilities/candidates/aliases; P:120 exact argument normalization including closed UNSUPPORTED versus generative SYSTEM_2 | Preview expresses the codec's actual candidate and response semantics |
| S1OA-19 wire parity | P:117 and P:137 compare actual production orchestrator HTTP payloads with public preview wire | Selection and argument requests match for each decision-enabled preset |
| No inspection effects or policy rewriting | P:57–59 empty decision/model requests and zero effects; P:104 exact persisted policy equals installed policy | Inspection is read-only and the mixed controller is not changed to make the test pass |
| Generative non-applicability | P:63–65 no contract with explicit reason; U:284 exact explanatory copy and U:285 no fabricated JSON block | Generative operations cannot masquerade as System 1 wire previews |

Reverse mapping: all new P assertions map to S1OA-18/19; U additions map to S1OA-19. Existing four-preset conversation execution remains unchanged and green. Adequacy A/B/C/D: spec-derived values asserted at public API/persistence boundaries, actual transport equality, baseline conventions retained, no existing tests weakened/deleted/skipped. There is one added test; the 18 opt-in skips predate T37.

## M11 discrimination proof

An isolated detached worktree at HEAD plus only the three T37 server/test changes ran the new persisted-seed test. Baseline: **1 pass, 0 fail, 307 assertions**. Replacing `this.materialization.inspect(space)` with `[]` in `decision-orchestrator.service.ts` produced **0 pass, 1 fail, 85 assertions** at P:85: expected the exact record_status mapping, received `[]`. Reversing the mutation restored **1 pass, 0 fail, 307 assertions**. The scratch worktree and dependency symlink were removed; no mutation touched the shared checkout.

Logs: `/tmp/s1oa-t37-sensor-baseline.log`, `/tmp/s1oa-t37-sensor-m11.log`, `/tmp/s1oa-t37-sensor-restored.log`. This is an author-run targeted sensor, not the independent final sensor.

## Gates and limitations

| Gate | Result |
| --- | --- |
| Focused public contract/persisted presets/editor DOM | **7 pass, 0 fail, 390 assertions, 3 files**; `/tmp/s1oa-t37-focused.log` |
| Feature aggregate | **1153 pass, 18 existing opt-in skips, 0 fail, 4277 assertions, 152 files**; `/tmp/s1oa-t37-aggregate.log` |
| Production/native renderer/Agent router/editor regression | **25 pass, 0 fail, 213 assertions, 5 files**; `/tmp/s1oa-t37-public.log` |
| Firefox strategy/layout/operational suspend-resume-reload | **6 pass, 31.5s**; `/tmp/s1oa-t37-browser.log` |
| TypeScript | **PASS**, `bunx tsc --noEmit`; `/tmp/s1oa-t37-tsc.log` |
| Production build | **PASS**, client/website/server; `/tmp/s1oa-t37-build.log` |
| Owned-source lint | **PASS**, 9 files, 0 errors, 16 existing-style non-null warnings; `/tmp/s1oa-t37-lint.log` |
| Task/spec validators | **PASS**, zero errors/warnings; `/tmp/s1oa-t37-tasks.log`, `/tmp/s1oa-t37-spec.log` |
| Completion validator | **Expected FAIL**, independent report still FAIL; `/tmp/s1oa-t37-state.log` |

Commands use the tasks.md bounded runner. Counts overlap; they are not summed. Global `check` and full-suite remediation are coordinated by the orchestrator, not reclassified as green by this worker. The prior independently observed 14 formatting errors and 4 failing full-suite batches are historical residuals until refreshed there. Live authenticated Jira/Laya was not rerun for this inspection-only repair. No push or external publication occurred.
