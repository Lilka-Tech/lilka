# Real team fanout campaign

The existing `parallelTeamModelScenario()` and `createParallelTeamQualitySmokeScenario()` keep their four-worker defaults. New exports in `team-quality-smoke.mjs`:

- `fanoutTeamDefinition({fanout, namespace})`: unique prompts/results, turn IDs and barrier IDs; fanout is exactly 1, 4, 16 or 40.
- `fanoutCampaignModelScenario({fanout, teams})`: strict matched HTTP script for one or two projects/teams.
- `createFanoutTeamQualitySmokeScenario({seed, createFixtures, fanout, teams, providerCap, teamCap})`: packaged runner scenario using actual UI submissions and normal team tools.
- `releaseFanoutWorkerWaves` / `inspectFanoutAdmission`: reusable barrier driver and cap oracle.

`seed` receives `{client, workspace, modelFixture, reuseModelId}` and returns `{projectId, agentId, conversationId, modelId}`. The updated normal-API `seedTeamQualitySmoke` satisfies this contract. For two teams, the second project must reuse the first model/provider identity. Creating two providers with the same URL would not test one provider budget.

The app process must be configured before launch for the selected campaign: provider cap 4; one team cap 4; two-team fairness campaign cap 2 per team. Default desktop cap 8 is sufficient. The two-team configuration must not be applied to the existing four-worker simultaneous-overlap campaign, which intentionally requires all four workers from the same team. The scenario never changes runtime limits itself.

Parent and leader start barriers ensure both teams enter before worker admission. Each worker holds a unique completion barrier. The driver waits for any admitted workers, never hard-codes request arrival order, validates provider/team occupancy over every HTTP phase, checks SQLite running ownership while held, and releases waves no larger than four. Both backlogged teams must make progress in each shared wave. The final oracle checks exact input/result and assistant/receipt/run identities for every worker, leaf topology, project scope and parent completion. For 40 workers this means 42 conversations and 41 child delivery receipts per team; two teams mean 88 strict HTTP requests.

`team-fanout.test.ts` exercises the fixture/driver with real loopback HTTP for 1/4/16/40 and 2x40, malformed cap/identity cases, missing worker-result suffix ambiguity, shared-model normal seed calls, and two-project SQLite golden receipts. These are fixture/component tests. They do not claim packaged execution until the root runner launches this scenario and records its independent oracles. Workers are in-process subagents, not child OS processes; the result explicitly reports `subprocessWorkers: false`.
