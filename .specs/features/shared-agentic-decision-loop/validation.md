# Shared agentic decision loop validation

## Validation: FAIL

**Date:** 2026-09-23
**Verdict:** FAIL — all 19 acceptance outcomes have focused evidence through `527f14ec4`, but the required repository build gate fails.
**Verifier:** independent sub-agent (author ≠ verifier)
**Spec:** `.specs/features/shared-agentic-decision-loop/spec.md`

## Scope and task state

T1–T18 are marked implemented in `tasks.md`. This re-verification ran at clean detached HEAD `527f14ec4` in `/private/tmp/lilka-sadl-final-verifier-fc5517138`; the shared checkout's concurrent dirty files were not used as gate evidence. The feature range is `cbc35ae87^..527f14ec4`, with interleaved Hook commits outside this review.

## Spec-anchored acceptance criteria

Evidence cites an assertion of the expected observable value. `PASS` means the cited outcome was asserted in a focused test; it does not override the failed global gate.

| AC | Spec-defined outcome and independent evidence | Result |
| --- | --- | --- |
| SADL-01 | Text-only chat starts choice run: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:262` asserts calls `['choice', 'Qual versão?', 'Answer from tools']`; `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:40` asserts the text in `state.userMessages`. | PASS |
| SADL-02 | Repeated identical `next_action` contract: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:38` asserts three `next_action` questions; `:42-43` asserts ordered Tool observations in later state. | PASS |
| SADL-03 | Live permission/schema/confirmation and lifecycle: `test/integration/server/lilka/messages/system-one-tool-invocation.integration.test.ts:22-23,36-76`. Ordinary chat journal: `test/integration/server/lilka/messages/system-one-journal.integration.test.ts:147-164` asserts success and failure stream, trace, persisted journal call/outcome and shared Tool/model IDs. | PASS |
| SADL-04 | Structured Tool results/errors enter later decisions: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:42-43` asserts ordered names and values; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:129` asserts `{toolName:'fail',ok:false,error:'disk failed'}`. | PASS |
| SADL-05 | Direct answer equals prior Tool result and reloads: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:263-269` asserts `11.0.0`, terminal `tool_result`, and emitted text; `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:44-46` asserts answer visible before/after reload. | PASS |
| SADL-06 | Closed argument candidates and validated open resume: `test/unit/server/lilka/modules/messages/outbound/adapters/typesafe-choice.codec.test.ts:47-51` asserts offered candidate/choice; `test/integration/server/lilka/messages/system-one-checkpoint.integration.test.ts:87-97` asserts conflict/type rejection and running state after valid input. | PASS |
| SADL-07 | Child invocation and correlation: `test/integration/server/lilka/messages/system-one-child-plan.integration.test.ts:207-234` asserts Jev-selected child Engine, Tool, scoped Hook, parent Tool result correlation and repeated child Hook calls. | PASS |
| SADL-08 | Stale grant/schema/input/confirmation rejected with zero effects: `test/integration/server/lilka/messages/system-one-tool-invocation.integration.test.ts:36-52,72-73`; child grant revocation: `test/integration/server/lilka/messages/system-one-checkpoint.integration.test.ts:167-169`. | PASS |
| SADL-09 | No implicit generative call on choice route: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:262` asserts choice route; `:361` asserts TypeSafe endpoint twice; the test's generative fixture throws if invoked at `:178-181`. Ordered fallback choice is asserted by `test/unit/server/lilka/modules/messages/domain/services/agent-execution-sequence.test.ts:25`. | PASS |
| SADL-10 | Blocked answer and zero Tool effects: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:87-90`. | PASS |
| SADL-11 | Repeated effect/step limit/cancellation: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:155-167,191-192`; resume effect once: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:89-93`. | PASS |
| SADL-12 | Normal chat generative stream/reload with zero choice requests: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:120-135`; real local ACP process through normal chat/reload: `:107-117`; existing generative Tool cycle: `test/e2e/lilka/chat/stream-types.e2e.test.ts:75-83`; ordered fallback: `test/unit/server/lilka/modules/messages/domain/services/agent-execution-sequence.test.ts:25`. | PASS (focused runtime) |
| SADL-13 | Persisted Engine, observation, terminal, status and text: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:263-269`; reload: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:44-46,57-62`. | PASS |
| SADL-14 | The actual Workshop Runtime tab shows live inspector Engine, authorized Tools, direct result, delegation, default label, limit and fallback together: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:138-160`; response text remains redacted. | PASS |
| SADL-15 | Untrusted text remains separate and cannot add action: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-state.adapter.test.ts:29-32` asserts message/observation separation; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-snapshot.adapter.test.ts:23-25` asserts injected `delete_all` absent. | PASS |
| SADL-16 | Deterministic bounded view and truncation trace: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-snapshot.adapter.test.ts:32-34` asserts identical repeat, preview length 100 and original/retained counts. | PASS |
| SADL-17 | Error is next-decision observation: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:128-132` asserts emitted error, observation and terminal blocked result. | PASS |
| SADL-18 | Exact configured default with no Tool: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:98-104` asserts `Hello.`, terminal source and zero effects; `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:57-62` asserts visible persisted default. | PASS |
| SADL-19 | Trusted instructions stable across decisions and separated from user text: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-state.adapter.test.ts:16-19,29-32`; `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:39-43` asserts first Agent instruction and user/Tool fields. Existing generative prompt path is separately asserted by `test/unit/server/lilka/modules/messages/outbound/adapters/ai.adapter.test.ts:1170-1178`. | PASS |

## Gate and discrimination sensor

The mandatory build gate is `bun run check && bun run test && bun run build`; final acceptance also requires `bun run test:e2e` and `bun run generate:check` (`tasks.md:21-29`). On clean `527f14ec4`, `bun run check` passed runtime policy and TypeScript, then failed at Biome with **135 errors, 561 warnings and 62 infos** over 4,183 files. The clean pre-feature `cbc35ae87^` baseline had 107 errors, 542 warnings and 62 infos. Comparing Biome error path/rule pairs on SADL-owned files against that baseline shows **zero new SADL-owned errors** after lint commits `e0656f145`, `559f47209` and `527f14ec4`; the single new error on a path touched by SADL commits is `src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts:0` (format), introduced by interleaved Hook work. The remaining global increase comes from concurrent Hook changes. The chain stopped at Biome; full test, build and full E2E remain unverified by this pass. Focused new journal, child-plan and DOM tests passed **7/7, 62 assertions**. Browser acceptance passed **8/8**, including actual ACP process, generative chat and visible inspector. `bun run generate:check` passed on clean `fc5517138`; it was not repeated after style-only commits. A real TypeSafe provider request was not run.

One behavior fault was injected into the detached disposable checkout; the shared source tree was not touched:

| Fault | Test result |
| --- | --- |
| `src/server/lilka/messages/outbound/adapters/system-one-engine.adapter.ts:135` bypass duplicate-effect guard | Killed: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:155` expected `repeated_effect` but received `step_limit` (5 pass, 1 fail). |

The mutated file was restored; the disposable checkout returned to clean porcelain. No shared source or test file was written by this verifier.

## Ranked gaps and fix plans

1. **Build gate, major:** Resolve the remaining repository Biome errors (including interleaved Hook changes), then rerun the exact build gate and full E2E. No completion claim is supported while `bun run check` exits 1.

**Overall:** not ready for PASS. SADL-03, SADL-07, SADL-12 and SADL-14 evidence gaps are closed; the global gate is the remaining blocker. No implementation or test files were changed by this verifier.

## Gate continuation on 2026-09-23

The implementation was checked again in isolated Git worktrees while the shared checkout continued its separate Hook/runtime migration. On clean `359f0afa6`, `bun run build` passed. `bun run test` first found a stale `test/test-manifest.json`; after regenerating that manifest in the disposable worktree, **1186/1197 batches passed**. The 11 failing batches cover plugin Hook import, snapshot merge, locale keys, project behaviors, harness Git, conversation generation, cognitive child execution, subagent execution, ToolSet lifecycle, auxiliary behaviors, and hidden behavior resources. Commit provenance and the failing expectations point to interleaved Hook/runtime migration; the System 1 journal, choice engine, child plan, and chat batches passed. This full-suite run does not support a PASS verdict.

The full `bun run test:e2e` on the same clean commit reached test 203/225 and exited at its configured **600000 ms** bound. All eight System 1/ACP/generative/inspector browser scenarios passed. Existing Tool error, Agency, and Code chat scenarios failed before the timeout; the unrun final 22 scenarios are unverified. `bun run build` passed independently. These results do not replace a complete E2E pass.

On a later clean `b67505f92`, `bun run check` passed the runtime policy and TypeScript phases, then found six Biome errors across five files. Applying only Biome's format/import fixes in that disposable worktree cleared Biome, and `check` proceeded to Knip, which reported 11 unused legacy behavior files. The shared checkout already staged removal of most of those files as part of the concurrent migration. No isolated fix was copied over those staged changes. The feature verdict remains **FAIL** until the migrated tree passes the exact gates and the Verifier rechecks it.
