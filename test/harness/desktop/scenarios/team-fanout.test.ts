import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import path from 'node:path';
import { startModelFixture } from '../fixtures/model-http';
import {
  assertTeamDatabaseOracle,
  fanoutCampaignModelScenario,
  fanoutTeamDefinition,
  inspectFanoutAdmission,
  parallelTeamModelScenario,
  releaseFanoutWorkerWaves,
} from './team-quality-smoke.mjs';

const request = async (fixture: any, turn: any, toolResults: string[] = []) => {
  const user = turn.match?.lastUserMessage ?? turn.expect?.lastUserMessage;
  const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'fixture-team-model',
      stream: true,
      messages: [...(user ? [{ role: 'user', content: user }] : []), ...toolResults.map((text) => ({ role: 'tool', content: JSON.stringify({ text }) }))],
      tools: [{ type: 'function', function: { name: 'execute_tool' } }],
    }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(text).toContain('[DONE]');
  return text;
};

test('fanout keeps the original four-worker fixture contract and rejects unsupported dimensions', () => {
  expect(JSON.stringify(parallelTeamModelScenario())).toBe(JSON.stringify(parallelTeamModelScenario({ fanout: 4 })));
  for (const fanout of [0, 2, 41]) expect(() => fanoutTeamDefinition({ fanout })).toThrow('TEAM_FANOUT_CONFIG_INVALID');
  expect(() => fanoutCampaignModelScenario({ teams: 3 })).toThrow('TEAM_CAMPAIGN_CONFIG_INVALID');
});

for (const [teams, fanout] of [
  [1, 1],
  [1, 4],
  [1, 16],
  [1, 40],
  [2, 40],
] as const) {
  test(`matched golden ${teams}x${fanout} uses bounded unordered waves and every result before synthesis`, async () => {
    const scenario = fanoutCampaignModelScenario({ teams, fanout });
    const definitions = Array.from({ length: teams }, (_, i) => fanoutTeamDefinition({ fanout, namespace: teams === 1 ? '' : `team${i + 1}` }));
    const teamCap = teams === 2 ? 2 : 4;
    const fixture = await startModelFixture({ scenario });
    try {
      for (const suffix of ['parent-delegates', 'leader-delegates']) {
        const phase = scenario.turns.filter((turn: any) => turn.id.endsWith(suffix));
        const pending = phase.map((turn: any) => request(fixture, turn));
        if (teams === 2) {
          const barriers = definitions.map((d) => `${d.prefix}${suffix === 'parent-delegates' ? 'parent' : 'leader'}-start`);
          await Promise.all(barriers.map((barrier) => fixture.waitForEvent((e) => e.type === 'barrier' && e.detail === barrier)));
          for (const barrier of barriers) fixture.releaseBarrier(barrier);
        }
        const responses = await Promise.all(pending);
        if (suffix === 'leader-delegates')
          for (const body of responses) {
            expect((body.match(/"tool_calls"/g) ?? []).length).toBeGreaterThanOrEqual(fanout);
          }
      }
      const driving = releaseFanoutWorkerWaves(fixture, definitions, { providerCap: 4, teamCap, timeoutMs: 10000 });
      for (let offset = 0; offset < fanout; offset += teamCap) {
        const wave = definitions.flatMap((d) => d.workers.slice(offset, offset + teamCap)).reverse();
        await Promise.all(
          wave.map((worker) =>
            request(
              fixture,
              scenario.turns.find((turn: any) => turn.id === worker.turnId),
            ),
          ),
        );
      }
      const overlap = await driving;
      expect(overlap.completed).toHaveLength(teams * fanout);
      expect(overlap.peak).toBe(Math.min(4, teams * Math.min(teamCap, fanout)));
      expect(overlap.waves.every((w) => w.turnIds.length <= 4)).toBe(true);
      if (teams === 2) expect(overlap.waves.every((w) => w.teams.every((t) => t.admitted > 0))).toBe(true);
      for (const definition of definitions) {
        const synthesis = scenario.turns.find((turn: any) => turn.id === `${definition.prefix}leader-synthesizes`)!;
        expect(() => synthesis.expect.validate({ messages: definition.workers.slice(1).map((worker) => ({ role: 'tool', content: worker.result })) })).toThrow(
          'TEAM_EXPECTED_TOOL_RESULT',
        );
        await request(
          fixture,
          synthesis,
          definition.workers.map((worker) => worker.result),
        );
        await request(
          fixture,
          scenario.turns.find((turn: any) => turn.id === `${definition.prefix}parent-synthesizes`),
          [definition.text.leader],
        );
      }
      fixture.assertComplete();
      expect(fixture.events.filter((e) => e.type === 'accepted')).toHaveLength(teams * (fanout + 4));
    } finally {
      await fixture.close();
    }
  }, 20000);
}

test('running-cap oracle rejects provider/team excess, duplicate dispatch and completion without admission', () => {
  const defs = [fanoutTeamDefinition({ fanout: 16 })];
  const accepted = (i: number) => ({ type: 'accepted', turnId: defs[0].workers[i].turnId });
  expect(() => inspectFanoutAdmission([0, 1, 2, 3, 4].map(accepted), defs, { providerCap: 4, teamCap: 16 })).toThrow('TEAM_PROVIDER_RUNNING_CAP_EXCEEDED');
  expect(() => inspectFanoutAdmission([0, 1, 2].map(accepted), defs, { providerCap: 4, teamCap: 2 })).toThrow('TEAM_SCOPED_RUNNING_CAP_EXCEEDED');
  expect(() => inspectFanoutAdmission([accepted(0), accepted(0)], defs)).toThrow('TEAM_WORKER_DISPATCH_DUPLICATE');
  expect(() => inspectFanoutAdmission([{ type: 'completed', turnId: defs[0].workers[0].turnId }], defs)).toThrow('TEAM_WORKER_COMPLETION_WITHOUT_ADMISSION');
});

test('two-project forty-worker SQLite oracle validates exact scoped inputs/results/receipts and rejects the last corrupted worker', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('H01_REQUIRED');
  const database = path.join(process.env.LILKA_DATA_DIR, 'team-fanout-oracle.sqlite');
  const db = new Database(database);
  db.exec(
    'CREATE TABLE conversation_entity(id TEXT,parentConversationId TEXT,projectId TEXT); CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,providerMetadata TEXT); CREATE TABLE conversation_generation_run_entity(id TEXT,status TEXT,conversationId TEXT)',
  );
  const message = (id: string, chat: string, role: string, content: string, run: string | null, metadata = {}) =>
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(id, chat, role, content, 'completed', run, JSON.stringify(metadata));
  const definitions = [1, 2].map((i) => fanoutTeamDefinition({ fanout: 40, namespace: `team${i}` }));
  try {
    for (const definition of definitions) {
      const parent = `${definition.namespace}-parent`,
        project = `${definition.namespace}-project`,
        leader = `${definition.namespace}-leader`;
      db.query('INSERT INTO conversation_entity VALUES (?,?,?)').run(parent, null, project);
      message(`${parent}-answer`, parent, 'assistant', definition.text.final, `${parent}-run`);
      db.query('INSERT INTO conversation_generation_run_entity VALUES (?,?,?)').run(`${parent}-run`, 'completed', parent);
      for (const [id, owner, prompt, result] of [
        [leader, parent, 'leader task', definition.text.leader],
        ...definition.workers.map((worker, i) => [`${definition.namespace}-worker${i}`, leader, worker.prompt, worker.result]),
      ]) {
        db.query('INSERT INTO conversation_entity VALUES (?,?,?)').run(id, owner, project);
        const receipt = {
          receiptId: `${id}-run`,
          generationRunId: `${id}-run`,
          messageId: `${id}-user`,
          sourceMessageId: `${id}-receipt`,
          subagentId: id,
          deliveryStatus: 'received',
          executionStatus: 'completed',
        };
        message(`${id}-user`, id, 'user', prompt, `${id}-run`, { subagentDelivery: receipt });
        message(`${id}-answer`, id, 'assistant', result, `${id}-run`);
        message(`${id}-receipt`, owner, 'assistant', '', null, { subagentDeliveryReceipt: receipt });
      }
      expect(await assertTeamDatabaseOracle(database, parent, definition.workers, definition.text, { projectId: project })).toMatchObject({
        conversations: 42,
        completedResults: 42,
        completedReceipts: 41,
      });
    }
    const definition = definitions[1];
    db.query('UPDATE message_entity SET content=? WHERE id=?').run('wrong input', 'team2-worker39-user');
    await expect(assertTeamDatabaseOracle(database, 'team2-parent', definition.workers, definition.text, { projectId: 'team2-project' })).rejects.toThrow(
      'TEAM_WORKER_INPUT_RESULT_MISMATCH',
    );
    db.query('UPDATE message_entity SET content=? WHERE id=?').run(definition.workers[39].prompt, 'team2-worker39-user');
    db.query('UPDATE conversation_entity SET projectId=? WHERE id=?').run('team1-project', 'team2-worker39');
    await expect(assertTeamDatabaseOracle(database, 'team2-parent', definition.workers, definition.text, { projectId: 'team2-project' })).rejects.toThrow(
      'TEAM_PROJECT_SCOPE_MISMATCH',
    );
  } finally {
    db.close();
  }
});

test('two-project normal seed reuses the first fixture model/provider without creating a second provider budget identity', async () => {
  const { seedTeamQualitySmoke } = await import('../fixtures/datasets/team-seed-api');
  const calls: Array<{ kind: string; input: any }> = [];
  let sequence = 0;
  const mutation = (kind: string) => ({
    mutate: async (input: any) => {
      calls.push({ kind, input });
      return { id: `${kind}-${++sequence}` };
    },
  });
  const client = {
    toolRouter: {
      queryTools: {
        query: async () => [
          { id: 'tool-team', name: 'spawn_subagent_team' },
          { id: 'tool-worker', name: 'spawn_subagent' },
        ],
      },
    },
    projectRouter: { createProject: mutation('project') },
    providerRouter: { createProvider: mutation('provider') },
    modelRouter: { createModel: mutation('model') },
    agentRouter: { createAgent: mutation('agent') },
    conversationRouter: { createConversation: mutation('conversation') },
  };
  const modelFixture = { baseUrl: 'http://127.0.0.1:12345/v1' };
  const first = await seedTeamQualitySmoke({ client, workspace: '/private/tmp/first-fixture', modelFixture });
  const second = await seedTeamQualitySmoke({ client, workspace: '/private/tmp/second-fixture', modelFixture, reuseModelId: first.modelId });
  expect(second.projectId).not.toBe(first.projectId);
  expect(second.modelId).toBe(first.modelId);
  expect(calls.filter((call) => call.kind === 'provider')).toHaveLength(1);
  expect(calls.filter((call) => call.kind === 'model')).toHaveLength(1);
  expect(
    calls.filter((call) => call.kind === 'agent').every((call) => call.input.modelId === first.modelId && call.input.executionSequence[0].id === first.modelId),
  ).toBe(true);
});
