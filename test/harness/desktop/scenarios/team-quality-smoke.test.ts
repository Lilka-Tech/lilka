import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { startModelFixture } from '../fixtures/model-http';
import { assertTeamDatabaseOracle, TEAM_TEXT, teamModelScenario } from './team-quality-smoke.mjs';

test('team scripted HTTP fixture enforces worker evidence before both syntheses', async () => {
  const scenario = teamModelScenario();
  const fixture = await startModelFixture({ scenario });
  try {
    const messages = [
      [{ role: 'user', content: TEAM_TEXT.prompt }],
      [{ role: 'user', content: `## Objective\n${TEAM_TEXT.objective}\n\n## Suggested Tasks\n1. ${TEAM_TEXT.task}` }],
      [{ role: 'user', content: TEAM_TEXT.task }],
      [{ role: 'tool', content: JSON.stringify({ text: TEAM_TEXT.worker }) }],
      [{ role: 'tool', content: JSON.stringify({ text: TEAM_TEXT.leader }) }],
    ];
    for (let index = 0; index < 5; index++) {
      const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'fixture-team-model',
          stream: true,
          messages: messages[index],
          tools: [{ type: 'function', function: { name: 'execute_tool' } }],
        }),
      });
      const reading = response.text();
      if (index === 2) {
        await fixture.waitForEvent((event) => event.type === 'barrier');
        fixture.releaseBarrier('worker-completion');
      }
      expect(response.status).toBe(200);
      expect(await reading).toContain('[DONE]');
    }
    fixture.assertComplete();
    expect(() => scenario.turns[3].expect.validate!({ messages: [{ role: 'tool', content: 'wrong' }] } as any)).toThrow('TEAM_EXPECTED_TOOL_RESULT');
  } finally {
    await fixture.close();
  }
});

test('independent team SQLite oracle rejects incomplete delivery even with final text', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('H01_REQUIRED');
  const database = join(process.env.LILKA_DATA_DIR, 'team-oracle.sqlite');
  const db = new Database(database);
  db.exec(
    'CREATE TABLE conversation_entity(id TEXT,parentConversationId TEXT); CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,providerMetadata TEXT)',
  );
  db.query('INSERT INTO conversation_entity VALUES (?,?)').run('leader', 'parent');
  db.query('INSERT INTO conversation_entity VALUES (?,?)').run('worker', 'leader');
  for (const [id, text] of [
    ['parent', TEAM_TEXT.final],
    ['leader', TEAM_TEXT.leader],
    ['worker', TEAM_TEXT.worker],
  ])
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(`${id}-answer`, id, 'assistant', text, 'completed', `${id}-run`, '{}');
  db.exec(
    "CREATE TABLE conversation_generation_run_entity(id TEXT,status TEXT,conversationId TEXT); INSERT INTO conversation_generation_run_entity VALUES ('parent-run','completed','parent')",
  );
  const insertReceipt = (id: string, parent: string) => {
    const receipt = {
      receiptId: `${id}-run`,
      messageId: `${id}-user`,
      sourceMessageId: `${id}-receipt`,
      generationRunId: `${id}-run`,
      subagentId: id,
      deliveryStatus: 'received',
      executionStatus: 'completed',
    };
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(
      `${id}-user`,
      id,
      'user',
      id === 'worker' ? TEAM_TEXT.task : 'leader task',
      'completed',
      `${id}-run`,
      JSON.stringify({ subagentDelivery: receipt }),
    );
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(
      `${id}-receipt`,
      parent,
      'assistant',
      '',
      'completed',
      null,
      JSON.stringify({ subagentDeliveryReceipt: receipt }),
    );
  };
  insertReceipt('leader', 'parent');
  insertReceipt('worker', 'leader');
  expect(await assertTeamDatabaseOracle(database, 'parent')).toMatchObject({ conversations: 3, completedReceipts: 2 });
  db.query('UPDATE message_entity SET content = ? WHERE id = ?').run('wrong worker input', 'worker-user');
  await expect(assertTeamDatabaseOracle(database, 'parent')).rejects.toThrow('TEAM_WORKER_INPUT_RESULT_MISMATCH');
  db.query('UPDATE message_entity SET content = ? WHERE id = ?').run(TEAM_TEXT.task, 'worker-user');
  db.query('UPDATE message_entity SET generationRunId = ? WHERE id = ?').run('unrelated-run', 'worker-answer');
  await expect(assertTeamDatabaseOracle(database, 'parent')).rejects.toThrow('TEAM_ASSISTANT_RECEIPT_RUN_MISMATCH');
  db.query('UPDATE message_entity SET generationRunId = ? WHERE id = ?').run('worker-run', 'worker-answer');
  db.query('UPDATE message_entity SET providerMetadata = ? WHERE id = ?').run(
    JSON.stringify({ subagentDeliveryReceipt: { receiptId: 'worker-run', executionStatus: 'processing' } }),
    'worker-receipt',
  );
  await expect(assertTeamDatabaseOracle(database, 'parent')).rejects.toThrow('TEAM_PARENT_RECEIPT_INVALID');
  db.close();
});

test('matched HTTP dispatch accepts reordered concurrent requests and rejects phase, ambiguity and replay', async () => {
  const request = (fixture: any, user: string) =>
    fetch(`${fixture.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', stream: true, messages: [{ role: 'user', content: user }] }),
    });
  const make = (id: string, user: string, after: string[] = []) => ({
    id,
    match: { lastUserMessage: user, after },
    expect: { model: 'm', lastUserMessage: user },
    chunks: [{ text: id }],
  });
  const fixture = await startModelFixture({
    scenario: {
      id: 'matched',
      dispatch: 'matched',
      turns: [
        make('init', 'init'),
        ...[1, 2, 3, 4].map((i) => ({ ...make(`worker${i}`, `task${i}`, ['init']), chunks: [{ barrier: 'all' }, { text: `result${i}` }] })),
      ],
    },
  });
  try {
    expect(await (await request(fixture, 'init')).text()).toContain('[DONE]');
    const pending = [4, 2, 1, 3].map(async (index) => (await request(fixture, `task${index}`)).text());
    await Promise.all([1, 2, 3, 4].map((index) => fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === `worker${index}`)));
    expect(fixture.events.filter((event) => event.type === 'completed')).toHaveLength(1);
    fixture.releaseBarrier('all');
    expect((await Promise.all(pending)).every((body) => body.includes('[DONE]'))).toBe(true);
    fixture.assertComplete();
    expect((await request(fixture, 'task1')).status).toBe(409);
    expect(() => fixture.assertComplete()).toThrow('FIXTURE_UNEXPECTED_REQUESTS');
  } finally {
    await fixture.close();
  }
  for (const [kind, turns, user, error] of [
    ['phase', [make('init', 'init'), make('next', 'next', ['init'])], 'next', 'FIXTURE_MATCH_UNEXPECTED_OR_PHASE'],
    ['ambiguous', [make('a', 'same'), make('b', 'same')], 'same', 'FIXTURE_MATCH_AMBIGUOUS'],
    ['unknown', [make('a', 'known')], 'unknown', 'FIXTURE_MATCH_UNEXPECTED_OR_PHASE'],
  ] as const) {
    const failing = await startModelFixture({ scenario: { id: kind, dispatch: 'matched', turns: turns as any } });
    try {
      const response = await request(failing, user);
      expect(response.status).toBe(409);
      expect(await response.text()).toContain(error);
    } finally {
      await failing.close();
    }
  }
});

test('parallel durable oracle rejects swapped worker inputs and distinct-run answers', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('H01_REQUIRED');
  const database = join(process.env.LILKA_DATA_DIR, 'parallel-team-oracle.sqlite');
  const db = new Database(database);
  const workers = [1, 2, 3, 4].map((index) => ({ prompt: `${TEAM_TEXT.task}_${index}`, result: `${TEAM_TEXT.worker}_${index}` }));
  db.exec(
    'CREATE TABLE conversation_entity(id TEXT,parentConversationId TEXT); CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,providerMetadata TEXT); CREATE TABLE conversation_generation_run_entity(id TEXT,status TEXT,conversationId TEXT)',
  );
  const message = (id: string, chat: string, role: string, content: string, run: string | null, metadata = {}) =>
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(id, chat, role, content, 'completed', run, JSON.stringify(metadata));
  message('parent-answer', 'parent', 'assistant', TEAM_TEXT.final, 'parent-run');
  db.exec("INSERT INTO conversation_generation_run_entity VALUES ('parent-run','completed','parent')");
  for (const [id, parent, prompt, answer] of [
    ['leader', 'parent', 'leader task', TEAM_TEXT.leader],
    ...workers.map((worker, index) => [`worker${index}`, 'leader', worker.prompt, worker.result]),
  ]) {
    db.query('INSERT INTO conversation_entity VALUES (?,?)').run(id, parent);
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
    message(`${id}-answer`, id, 'assistant', answer, `${id}-run`);
    message(`${id}-receipt`, parent, 'assistant', '', null, { subagentDeliveryReceipt: receipt });
  }
  try {
    expect(await assertTeamDatabaseOracle(database, 'parent', workers)).toMatchObject({ conversations: 6, completedReceipts: 5 });
    db.query('UPDATE message_entity SET content = ? WHERE id = ?').run(workers[1].prompt, 'worker0-user');
    db.query('UPDATE message_entity SET content = ? WHERE id = ?').run(workers[0].prompt, 'worker1-user');
    await expect(assertTeamDatabaseOracle(database, 'parent', workers)).rejects.toThrow('TEAM_WORKER_INPUT_RESULT_MISMATCH');
    db.query('UPDATE message_entity SET content = ? WHERE id = ?').run(workers[0].prompt, 'worker0-user');
    db.query('UPDATE message_entity SET content = ? WHERE id = ?').run(workers[1].prompt, 'worker1-user');
    db.query('UPDATE message_entity SET generationRunId = ? WHERE id = ?').run('unrelated-run', 'worker3-answer');
    await expect(assertTeamDatabaseOracle(database, 'parent', workers)).rejects.toThrow('TEAM_ASSISTANT_RECEIPT_RUN_MISMATCH');
  } finally {
    db.close();
  }
});

test('team model context capacity is admitted by the actual CREATE DTO, preserves default and rejects invalid input before mutations', async () => {
  const { seedTeamQualitySmoke } = await import('../fixtures/datasets/team-seed-api');
  const { fixtureUuid } = await import('../fixtures/datasets/skills-data');
  const { CreateModelSchema } = await import('@/server/lilka/models/inbound/dtos/model.dto');
  const { CreateProjectSchema } = await import('@/server/lilka/projects/inbound/dtos/project.dto');
  const { CreateProviderSchema } = await import('@/server/lilka/providers/inbound/dtos/provider.dto');
  const { CreateAgentSchema } = await import('@/server/lilka/agents/inbound/dtos/agent.dto');
  const { CreateConversationSchema } = await import('@/server/lilka/conversations/inbound/dtos/conversation.dto');
  const capture = () => {
    const calls: any[] = [];
    let queries = 0;
    const mutation = (method: string, schema: any) => ({
      mutate: async (input: any) => {
        const parsed = schema.parse(input);
        calls.push({ method, input: parsed });
        return { id: fixtureUuid(method + calls.length) };
      },
    });
    return {
      calls,
      get queries() {
        return queries;
      },
      client: {
        toolRouter: {
          queryTools: {
            query: async () => {
              queries++;
              return ['spawn_subagent_team', 'spawn_subagent'].map((name) => ({ name, id: fixtureUuid(name) }));
            },
          },
        },
        projectRouter: { createProject: mutation('project', CreateProjectSchema) },
        providerRouter: { createProvider: mutation('provider', CreateProviderSchema) },
        modelRouter: {
          createModel: mutation('model', CreateModelSchema),
          updateModel: {
            mutate: async () => {
              throw Error('UNSUPPORTED_CONTEXT_UPDATE_MUST_NOT_RUN');
            },
          },
        },
        agentRouter: { createAgent: mutation('agent', CreateAgentSchema) },
        conversationRouter: { createConversation: mutation('conversation', CreateConversationSchema) },
      },
    };
  };
  for (const modelContextWindow of [undefined, 131072]) {
    const c = capture();
    await seedTeamQualitySmoke({
      client: c.client,
      workspace: '/private/team-fixture',
      modelFixture: { baseUrl: 'http://127.0.0.1:12345/v1' },
      ...(modelContextWindow === undefined ? {} : { modelContextWindow }),
    });
    expect(c.calls.map((row) => row.method)).toEqual(['project', 'provider', 'model', 'agent', 'conversation']);
    expect(c.calls.find((row) => row.method === 'model').input.contextWindow).toBe(modelContextWindow ?? 32768);
  }
  for (const modelContextWindow of [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '131072']) {
    const c = capture();
    await expect(
      seedTeamQualitySmoke({
        client: c.client,
        workspace: '/private/team-fixture',
        modelFixture: { baseUrl: 'http://127.0.0.1:12345/v1' },
        modelContextWindow: modelContextWindow as any,
      }),
    ).rejects.toThrow('CONTEXT_WINDOW_INVALID');
    expect(c.calls).toHaveLength(0);
    expect(c.queries).toBe(0);
  }
});
