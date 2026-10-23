# Packaged SC14/SC17 parent/worker dialogue at capacity1

Root opt-in integration, using its existing tracked fixture registration:

```js
import { createDialogueTeamQualitySmokeScenario } from '../scenarios/dialogue-team-quality-smoke.mjs';
const scenario = createDialogueTeamQualitySmokeScenario({
  seed: seedTeamQualitySmoke,
  createFixtures: async ({ scenario }) => {
    const modelFixture = await startModelFixture({ scenario });
    // Register fixture with the outer root cleanup, as in existing team scenarios.
    return { modelFixture };
  },
});
quality.dialogue = await scenario(context);
```

The app must start with `LILKA_EXECUTION_MAX_DESKTOP=1`, `LILKA_EXECUTION_MAX_TEAM=1`, `LILKA_EXECUTION_MAX_PROVIDER=1`. The scenario checks these run-environment values; it does not mutate limits or launch another app.

Tools come from existing `subagent.tools.ts` and team harness contracts: the parent calls `execute_tool/spawn_subagent_team`, leader calls `execute_tool/spawn_subagent`, worker calls `execute_tool/ask_parent`. There is no invented `join` tool: joining is the normal spawn operation waiting for the child result while the leader answer loop remains able to answer.

Seven actual HTTP requests, matched by exact last user content and explicit completed predecessors:
parent delegates → leader delegates → worker asks → leader answers → worker resumes → leader synthesizes → parent final response. The real composer starts the parent request; no generation/dispatcher/component replacement is used.

The answer request includes unpredictable question/subagent UUIDs. A definition-owned getter reads only the durable SQLite question, checks real topology/owner/project/leader run and receipt, and assembles an independent golden prompt from the existing executor contract. It does not call the product prompt builder and does not change the shared HTTP matcher. Missing pending records cannot match; wrong ownership, UUIDs, question or context throw.

Barriers expose two durable stages: pending question before the answer is emitted; answered outcome with the same question/subagent identity before resumed worker output. Final independent SQLite oracle checks exactly one leader/worker, completed child receipts and parent result/run, plus one question and exact answered outcome. HTTP7 unique accepted requests and normal fixture completion reject retries/duplicate effects. Side-effect counters are explicitly derived from durable topology/receipt/question identities, not an invented tool journal.

Contract tests use private file SQLite and actual loopback HTTP. Negatives cover wrong owner/question/run/outcome and a wrong question UUID that cannot dispatch an otherwise identical answer prompt. They validate fixture/oracle contracts; packaged execution remains required and belongs to root. Evidence is `dialogue-team.json` plus the outer fixture event log. Failed paths never return passed.

Fixture permission correction after packaged V8 evidence: the ordinary team seed intentionally grants only spawn tools. Worker role filtering removes those at worker depth, leaving no discovery tool. This dialogue scenario now resolves exactly one catalog ID for each spawn tool and `ask_parent`, then uses normal `updateAgent` to grant all three before UI submission. The worker request still strictly requires `execute_tool`; missing grants are not hidden by weakening that oracle.
