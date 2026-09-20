# Validation: Agent composition - PASS

**Verdict**: PASS

Implemented controls pass the deterministic gates and all five discrimination mutations remain killed. Actual Cursor and Kiro ACP auxiliaries pass with `LILKA_COGNITIVE_REAL_ENGINES=1`. Actual Jev behavioral cases pass with `LILKA_COMPOSITION_REAL_JEV=1` when `TYPESAFE_API_KEY` is supplied (session used root `JEV_API_KEY` aliased in-shell; not read from repo `.env` by the test runner). These integrations are not validated by fixtures when opted in. No Cursor timeout fix was required in code—the prior failure was environmental/transient relative to this rerun.

**Date:** 2026-09-20 (re-verification); prior independent review 2026-09-19  
**Spec:** `.specs/features/agent-composition/spec.md`  
**Verifier:** independent `/root/composition_verifier`, not an implementation author  
**Diff range:** `ab04c436c67834c0bbcd7c8e99813197130349b4` to current working tree, including untracked composition files. The tree already contained substantial unrelated changes. This review covers the composition/runtime/agency/proposal/editor surface identified by the spec and its tests, not every pre-existing dirty file. No feature commits existed at verification time.

## Task completion

| Task | Verification state | Limit |
| --- | --- | --- |
| T1 | Composition authority, migration and contract controls pass | — |
| T2 | Bounded links, nested trace, ACP denial, consultation and transfer controls pass | ACP tools intentionally unsupported |
| T3 | Persisted process, routing, evidence, retries, source reconciliation and portable policy pass | — |
| T4 | Review defaults, actual memory target, instruction target and version guards pass | Changed-source proposals blocked for explicit reconciliation (by design) |
| T5 | Existing editor tests and automated Firefox smoke pass | Human UAT not performed |
| T6 | Four editable ordinary seeds, persisted links and idempotent installation pass | — |
| T7 | Bounded regression/build/sensor gates and real Jev opt-in pass | — |

Tasks were still uncommitted and completion boxes remained open at review time. Root owns commit reconciliation and final task status. A passing implementation gate must not turn the blocked integration into a completed task.

## Spec-anchored acceptance criteria

PASS means the stated control has observed assertion evidence. There are **21 PASS and 0 PARTIAL** criteria, with no criterion counted as covered without a specific assertion. No precise numerical accuracy guarantee is inferred from configurable thresholds.

| AC | Required outcome and evidence | Result |
| --- | --- | --- |
| COMP-01 | Primary route and configured capabilities, independent of seed name. `test/unit/server/lilka/modules/cognitive-runtime/composition-authority.test.ts:19` iterates all four labels and asserts `isDecisionOnly`, `isDecisionLed`, and `permitsGenerativeExecution` before/after an edited route. `test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts:87` executes all four seeds and asserts zero automatic delegation. | PASS |
| COMP-02 | Preserve engines, shadow authority and unrelated fields while migrating once. `test/integration/server/lilka/cognitive-runtime/cognitive-policy-persistence.integration.test.ts:112` asserts exact name, prompt, model, policy and raw ACP command after repeated migration; `test/unit/server/lilka/modules/cognitive-runtime/composition-authority.test.ts:49` asserts ordered engines and shadow participation. | PASS |
| COMP-03 | Structured engine identity, candidates, criteria and distinct measures. `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:433` asserts confidence absent, probability `0.55`, one selected candidate and exact operational engine. `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx:32` asserts separate probability/confidence/score and evidence labels in rendered output. | PASS |
| COMP-04 | No configured generation produces zero hidden calls. `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts:894` asserts the exact operational result, `calls === 0`, no tool call and zero generation usage. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:275` checks explicit abstention and zero writer/delegation calls without a writer. | PASS |
| COMP-05 | Child permissions/context only narrow; attempts, concurrency, depth, deadlines and output bounds apply. `test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts:43` asserts exact tool intersection, `:56` exact scoped retrieval, `:100` exhausted attempts, `:109` concurrency rejection. `test/unit/server/lilka/modules/messages/outbound/adapters/closed-child-tools.test.ts:138` asserts in-flight cancellation. `test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts:1048` asserts native permission cancellation. ACP uses a disclosed byte ceiling rather than an unavailable native token cap. | PASS |
| COMP-06 | Consultation resumes the caller, correlated transfer stops its continuation, trace identifies ownership. `test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts:122` asserts a valid transfer and rejects wrong control/owner/error/call IDs. `test/integration/server/lilka/composition/real-advisor-acp.integration.test.ts:85` asserts real Kiro consult owner equals caller. `test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts:204` asserts nested caller, recipient, context and returned ownership. | PASS |
| COMP-07 | Saved auxiliary links and engines change behavior without an enum edit. `test/unit/client/lilka/features/console/views/AgentsView/cognitive-policy-editor.dom.test.tsx:145` asserts the new route/controller and removal of preset authority. `test/unit/server/lilka/modules/projects/project-snapshot-advisor-bindings.test.ts:81` asserts remapped persisted binding/policy. Firefox readback in `output/playwright/composition/persisted-smoke-evidence.json` shows an edited System 1 only with a model primary and added advisor. | PASS |
| COMP-08 | Ordinary editable versioned seeds, inactive automation, reinstall retains edits. `test/integration/server/lilka/cognitive-runtime/composition-seeds.integration.test.ts:47` asserts stable IDs and edited name/prompt; `:51` asserts four installation receipts. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:509` asserts unchanged customized agency policy on reinstall. `test/unit/server/lilka/modules/agencies/domain/conversation-processing.test.ts` asserts seed disabled and all durable routes review. | PASS |
| COMP-09 | Independent subjects and consequences can coexist without duplicated shared consequences. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:243` asserts both subjects relevant but only `a` in the memory handoff and one proposal. `:207` asserts catalog + memory + instruction with two pending proposals and shared evidence. `test/integration/server/lilka/composition/real-jev-decisions.integration.test.ts:87` asserts per-question selections for `two-subjects-one-durable` (Atlas yes, Beacon no) against live Jev. | PASS |
| COMP-10 | Mention, brainstorm, old facts and insufficient evidence avoid unjustified writes. `test/unit/server/lilka/modules/agencies/domain/conversation-processing.test.ts:92` asserts catalog only for hypothesis/complaint; `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:354` asserts zero proposals/writer calls for non-novel or uncertain evidence, and `:362` zero extra calls for oversized novelty context. `real-jev-decisions.integration.test.ts:87` asserts `brainstorm-not-decision` and `insufficient-and-untrusted` selections match expected yes/no/insufficient on live Jev. | PASS |
| COMP-11 | A complaint yields a bounded instruction delta instead of an absolute rule. `test/integration/server/lilka/agencies/conversation-processing-real-writer.integration.test.ts:113` asserts task scope, missing/required information and absence of an absolute questioning ban. Actual LM Studio output is preserved in `.specs/features/agent-composition/conversation-processing-real-writer-evidence.json:15`. Decision eligibility was controlled; drafting was real. | PASS |
| COMP-12 | Handoff retains actual evidence, permitted target, expected task, uncertainty and return control. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:240` asserts an edited expectedResult, caller return and only subject `a`; `:459` asserts later correction text, actual project and no tool/destination widening. Schema and candidate validation reject unknown criteria/answers. | PASS |
| COMP-13 | Durable effects begin pending with actual target/body/evidence and no prior mutation. `test/integration/server/lilka/agencies/conversation-processing-real-writer.integration.test.ts:104` asserts every proposal pending; `:116` original target prompt unchanged and memory page absent before explicit Apply. The persisted fixture likewise asserts memory and agent_prompt proposal types and requiresReview. | PASS |
| COMP-14 | Reviewed writes affect real consumed resources and stale versions/revisions cannot overwrite. `test/integration/server/lilka/improvements/versioned-proposals.integration.test.ts:67` asserts conflict and preserved newer prompt, then exact appended authorized prompt at `:77`. `test/integration/server/lilka/improvements/memory-proposals-real.integration.test.ts:39` asserts actual ai-memory body, idempotent retry and stale overwrite rejection. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:442` asserts old proposal Apply blocked after a correction removes eligibility. | PASS |
| COMP-15 | Successful siblings and stable consequence identity survive retry, append and rejection. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:308` checks failed instruction retry retains the memory proposal, creates only two proposals and uses three draft attempts. `:400` checks appended context cannot duplicate or resurrect pending/rejected effects despite novelty=yes; `:444` checks one proposal/one draft after retraction. | PASS |
| COMP-16 | Evidence cannot elevate scope/capability/destinations. `test/integration/server/lilka/agencies/conversation-processing.integration.test.ts:460` asserts malicious evidence still targets only the authorized project and mayExecuteTools/mayChangeDestination=false; `:491` asserts cross-project/self/inactive rejection before inference. `test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts:1048` proves an ACP allow request is denied by the boundary rather than relying on prompt compliance. | PASS |
| COMP-17 | Existing editors expose effective composition and process configuration. `test/unit/client/lilka/features/workshop/composition-policy-editors.dom.test.tsx:127` asserts independently saved application policy and output instructions without changing siblings. The same file at `:208` asserts stale-source Apply disabled while Reject works. Agent editor tests assert engine/context/tool/limit changes, and automated Firefox verifies persisted edit/reload. | PASS |
| COMP-18 | Missing engine/credential/capability is identified with no substitute. `test/unit/client/lilka/features/console/views/AgentsView/cognitive-policy-editor.dom.test.tsx:182` asserts incompatible/missing/denied engine diagnostics; `test/integration/server/lilka/cognitive-runtime/composition-seeds.integration.test.ts:39` asserts an empty unconfigured generation route and explicit missing configuration. Firefox persisted manual failure reports missing decision participant and all three call counters zero. | PASS |
| COMP-19 | Fixtures and actual engines are separated and blockers honest. `real-jev-decisions.integration.test.ts:5` documents no fetch fixture; `:48` fails closed without `TYPESAFE_API_KEY`; with key + `LILKA_COMPOSITION_REAL_JEV=1` (2026-09-20 closure run) **4 pass, 0 fail** (~315–1087 ms/case, one Jev call each, zero generative/delegation). With `LILKA_COGNITIVE_REAL_ENGINES=1`, `real-advisor-acp.integration.test.ts:83-98` passes Cursor and Kiro; HTTP/model stub counters stay zero. LM Studio writer evidence remains in `conversation-processing-real-writer-evidence.json`. | PASS |
| COMP-20 | Representative runs report latency/calls/delegations and available usage, trivial cases avoid fan-out. `test/e2e/lilka/cognitive-runtime/composition-seeds.e2e.test.ts:98` asserts zero trivial delegations; `:109` one decision call and no model requests for decision seeds. `.specs/features/agent-composition/conversation-processing-real-writer-evidence.json:6` reports 9,831ms, two decision fixture requests, two real writer calls/delegations, 2,154 input and 561 output tokens. Actual Kiro reports 6,690ms and one delegation; unavailable ACP usage is not claimed as zero. | PASS |
| COMP-21 | Covered regressions include memory, knowledge, tools, advisors, agency, persistence/history, permissions and UI. Final bounded regression recorded in `t7-validation-evidence.md:9` has 755 pass/1 packaged-runtime skip/0 fail; final independent full gate has 156 pass/8 actual-provider opt-in skips/0 fail. Project permission/import/reference tests, actual scoped memory read/write/version checks, and editor/browser checks provide layer-specific evidence. This does not establish that every repository path is regression-free. | PASS |

## Independent gates

| Command / boundary | Final observed result |
| --- | --- |
| Tasks quick command: cognitive-runtime unit + advisor-boundary + conversation-processing domain | 382 passed, 0 failed, 1,268 assertions, 39 files; `/tmp/lilka-verifier-quick.log` |
| Tasks full command: composition integrations + persisted/portable conversation processing + project units | 156 passed, 8 skipped, 0 failed, 9,852 assertions, 42 files; `/tmp/lilka-verifier-full4.log` |
| `bun run typecheck` after final reconciliation | Exit 0; `/tmp/lilka-verifier-typecheck4.log` |
| `bunx vite build --config src/client/lilka/vite.config.ts` | Exit 0, 3.01s; `/tmp/lilka-verifier-build.log`; large-bundle warning retained |
| Scratch baseline for sensor's four suites | 76 passed, 0 failed, 267 assertions |
| Root broad memory/knowledge/tool/agency/advisor/improvement regression | 755 passed, 1 existing packaged-launcher skip, 0 failed, 2,610 assertions; actual log inspected |
| Root ACP protocol boundary | 60 passed, 0 failed; malicious permission request cancelled |
| Root nested runtime activity | 11 passed, 0 failed, 55 assertions |
| Actual memory | ai-memory 2.0.3 isolated create/read/write/retry/conflict passes |
| Actual LM Studio process writer | 17 assertions pass; exact seed instructions and two applied controlled proposals |
| Actual Kiro under final permission-denial policy | 1 passed, 0 failed, 10 assertions; unrelated Cursor filtered out by test name |
| Actual ACP auxiliaries (2026-09-20 root re-verify) | `LILKA_COGNITIVE_REAL_ENGINES=1`: 2 passed, 0 failed, 20 assertions; Cursor + Kiro both PASS |
| Actual Jev behavioral opt-in (2026-09-20 closure) | `LILKA_COMPOSITION_REAL_JEV=1` with `TYPESAFE_API_KEY` (aliased from root `JEV_API_KEY` in shell): **4 passed, 0 failed**, 16 expect() calls, ~2.53s total |

The full-gate default skips are the two actual ACP tests and their lifecycle hooks, plus four actual Jev behavior cases when opt-in env is unset. Opt-in ACP runs succeed here; opt-in Jev runs fail closed without the key. Earlier independent full/typecheck runs caught in-progress key ordering, invalid entity field names and TypeORM metadata typing; prior reruns replaced those failures after fixes.

An exact pre-feature runner count cannot be reconstructed from the already-dirty starting tree and overlapping prior work. Review of changed tests shows old four-mode UI expectations replaced by user-requested composition outcomes, not silently weakened to retain obsolete behavior. Provider skips remain explicit. No tests were modified by this verifier.

## Discrimination sensor

A copy of current `src` and `test` plus configuration was made in a temporary directory; native build output was excluded, and installed dependencies were linked read-only by convention. Each mutation changed only its scratch source file, ran the responsible suite, then restored the scratch source. No stash or real-tree source mutation occurred.

| ID | Injected fault | Assertion which killed it | Result |
| --- | --- | --- | --- |
| M1 | Remove caller capability intersection at `src/server/lilka/messages/domain/services/advisor-boundary.ts:68` | `advisor-boundary.test.ts:43`: exact allowed tools becomes incorrectly `[read, write]` | KILLED |
| M2 | Disable per-binding call limit at `src/server/lilka/messages/domain/services/advisor-boundary.ts:113` | `advisor-boundary.test.ts:100`: exhausted call no longer throws `advisor_call_limit` | KILLED |
| M3 | Disable instruction target version conflict at `src/server/lilka/improvements/domain/services/improvement-proposal-applier.service.ts:70` | `versioned-proposals.integration.test.ts:67`: stale apply resolves instead of rejecting | KILLED |
| M4 | Treat a required negative signal as eligible at `src/server/lilka/agencies/domain/conversation-processing.ts:102` | `conversation-processing.test.ts:44` and `:92`: extra durable routes appear | KILLED |
| M5 | Disable bounded ACP native permission denial at `src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1815` | `acp-stream.adapter.test.ts:1048`: returns selected/once instead of cancelled | KILLED |

**Sensor depth:** five manual behavior mutations for authorization/data-integrity paths. **Result:** 5 killed, 0 survived. These were assertion failures at intended outcomes, not import or syntax failures.

Durable details: `mutation-sensor-results.json`. Real-tree porcelain was identical before/after; source/test content SHA-256 was identical: `4fc7ce0bd94706ef3ddadf0e5da9c2e37d53bb1f2bb76549e3aba14f11d61dcc`. The scratch directory was deleted. Logs remain in `/tmp/lilka-composition-sensor-evidence/`.

## Findings fixed during independent review

1. ACP auxiliary cleared capabilities but the shared native permission handler still auto-allowed requested operations. An explicit deny policy now reaches the actual handler and is covered by a scripted malicious protocol request and M5.
2. Event identity included the entire conversation hash, so append/reprocess could duplicate or resurrect consequences. Stable event/consequence identity now survives context revisions, with pending/rejected tests independent of novelty predictions.
3. A changed context could leave an old proposal applicable, especially when the new decision changed to no-action. Reconciliation now precedes eligibility, persists a blocking marker, and the existing Apply path/UI refuse the obsolete proposal. The retraction test observes one retained proposal and one draft.
4. Writer output contracts were hidden fixed strings. They now live in editable route configuration and reach the actual handoff; DOM and persisted assertions confirm custom values.
5. Novelty assessment could exceed the configured context cap using existing records. It now abstains before another inference call, with exact status, reason and call-count assertions.
6. Nested advisor execution lacked nested caller/context/control activity. Root added a private runtime event bridge and a persisted nested scenario asserting both handoff and returned ownership.

Review fixes stayed within the bounded fix/re-verify process. No surviving mutation or reviewed implementation gap remains open. External integration blockers below are not implementation passes.

## Remaining blockers and limits

- **Actual Jev:** Root repo `.env` may use `JEV_API_KEY`; runtime and bounded tests read **`TYPESAFE_API_KEY` only** (see `real-jev-decisions.integration.test.ts:48` and `cognitive-engine-catalog.service.ts`). For tests, `export TYPESAFE_API_KEY="$JEV_API_KEY"` after sourcing `.env`, or add `TYPESAFE_API_KEY` to `src/infrastructure/env/.env` for `start:dev` — do not commit secrets. Optional `LILKA_JEV_MODEL` overrides default `jev-latest`.
- **Actual Cursor/Kiro ACP:** pass with `LILKA_COGNITIVE_REAL_ENGINES=1` when `cursor-agent` / `kiro-cli` are installed and authenticated (`cursor-agent status`, `kiro-cli whoami`). Not a substitute for Jev.
- **Human UAT:** not performed. Automated real Firefox smoke covers install/edit/reload/readiness; it is not evidence of user acceptance or every review interaction.
- **Automatic decision-origin triggers:** the existing decision boundary suppresses generic automatic triggers; UI and documentation state this, and manual processing remains available. The queued authorization envelope has not been widened silently.
- **ACP auxiliary capability:** native tools are intentionally unsupported/denied, and output uses a conservative byte cap because ACP has no equivalent hard output-token control. This capability difference is disclosed.
- **Source revision:** old pending memory/instruction proposals are blocked for reconciliation rather than rewritten. Previously applied effects are retained. No personal production memories/instructions were used for these tests.
- **Workspace/commits:** surgical preservation was reviewed against current changes, but no pristine pre-task baseline exists for attributing every dirty hunk. There was no reset/stash by this verifier. Atomic commit closure remains root's responsibility.

## Code quality and close gate

Implementation reuses existing Agent/Agency, advisor permissions, Improvements/Knowledge reviews, scoped memory and editor mechanisms. New behavior-relevant writer contracts, criteria and limits are visible configuration. Candidate/target authorization is distinct from interpretation. The high-risk scope, stale target and route tests assert payload values, not merely call occurrence. Applicable guidelines are `.cursor/skills/tlc-spec-driven/SKILL.md`, `references/validate.md` and `references/coding-principles.md`.

The overall verdict is **PASS / ready for atomic task commits** with documented limits (human UAT, ACP capability disclosure, source-revision policy) unchanged. Cursor/Kiro/LM/memory evidence from prior runs remains valid within its scope.

`validate_state.py agent-composition` was executed after this PASS update (2026-09-20). Prior grounded review lessons L-020–L-025 remain; no new lessons recorded on Jev closure.
