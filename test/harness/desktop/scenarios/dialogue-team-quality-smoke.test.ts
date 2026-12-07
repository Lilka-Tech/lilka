import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { startModelFixture } from '../fixtures/model-http/index';
import {
  DIALOGUE_TEXT,
  dialogueAnswerPrompt,
  dialogueResumePrompt,
  dialogueTeamModelScenario,
  grantDialogueTools,
  readDialogueRows,
} from './dialogue-team-quality-smoke.mjs';

const ids = {
  parent: '10000000-0000-4000-8000-000000000001',
  leader: '10000000-0000-4000-8000-000000000002',
  worker: '10000000-0000-4000-8000-000000000003',
  question: '20000000-0000-4000-8000-000000000001',
  run: '30000000-0000-4000-8000-000000000001',
};
function database() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
  const db = new Database(`${process.env.LILKA_DATA_DIR}/dialogue-oracle-${crypto.randomUUID()}.sqlite`);
  db.exec(
    'CREATE TABLE conversation_entity(id TEXT,parentConversationId TEXT,projectId TEXT);CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,generationRunId TEXT,providerMetadata TEXT);CREATE TABLE subagent_dialogue_record(questionId TEXT,runId TEXT,subagentId TEXT,state TEXT,payload TEXT,outcome TEXT);',
  );
  for (const [id, parent] of [
    [ids.parent, null],
    [ids.leader, ids.parent],
    [ids.worker, ids.leader],
  ])
    db.query('INSERT INTO conversation_entity VALUES (?,?,?)').run(id, parent, 'fixture-project');
  db.query('INSERT INTO message_entity VALUES (?,?,?,?,?)').run(
    'input',
    ids.leader,
    'user',
    ids.run,
    JSON.stringify({ subagentDelivery: { subagentId: ids.leader, generationRunId: ids.run } }),
  );
  const payload = {
    questionId: ids.question,
    runId: ids.run,
    subagentId: ids.worker,
    question: DIALOGUE_TEXT.question,
    context: DIALOGUE_TEXT.context,
    depth: 2,
  };
  db.query('INSERT INTO subagent_dialogue_record VALUES (?,?,?,?,?,?)').run(ids.question, ids.run, ids.worker, 'pending', JSON.stringify(payload), null);
  return db;
}
test('SC14/17 independent durable oracle refuses wrong owner, question, run and answer', () => {
  const db = database();
  try {
    const row = readDialogueRows(db, ids.parent);
    expect(row).toMatchObject({ questionId: ids.question, subagentId: ids.worker, leaderId: ids.leader, state: 'pending' });
    expect(dialogueAnswerPrompt(row)).toContain(`[dialogue-source questionId=${ids.question} subagentId=${ids.worker}]`);
    expect(() => readDialogueRows(db, ids.worker)).toThrow('WRONG_OWNER');
    expect(() => readDialogueRows(db, ids.parent, { ...DIALOGUE_TEXT, question: 'WRONG_QUESTION' })).toThrow('EXACTLY_ONE_QUESTION');
    db.query('UPDATE subagent_dialogue_record SET runId=?').run('wrong-run');
    expect(() => readDialogueRows(db, ids.parent)).toThrow('IDENTITY');
    db.query('UPDATE subagent_dialogue_record SET runId=?').run(ids.run);
    db.query('UPDATE subagent_dialogue_record SET state=?,outcome=?').run('answered', JSON.stringify({ status: 'answered', answer: 'wrong' }));
    expect(() => readDialogueRows(db, ids.parent, DIALOGUE_TEXT, { state: 'answered' })).toThrow('OUTCOME');
    db.query('UPDATE subagent_dialogue_record SET outcome=?').run(JSON.stringify({ status: 'answered', answer: DIALOGUE_TEXT.answer }));
    expect(readDialogueRows(db, ids.parent, DIALOGUE_TEXT, { state: 'answered' }).state).toBe('answered');
  } finally {
    db.close();
  }
});
test('SC14/17 matched real HTTP fixture enforces durable exact question identity and resumed context without running the app', async () => {
  const db = database();
  const scenario = dialogueTeamModelScenario(() => readDialogueRows(db, ids.parent));
  const fixture = await startModelFixture({ scenario });
  const request = async (content: string, messages: any[] = []) => {
    const response = await fetch(fixture.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'fixture-team-model',
        stream: true,
        messages: [...messages, { role: 'user', content }],
        tools: [{ function: { name: 'execute_tool' } }],
      }),
    });
    expect(response.status).toBe(200);
    return response.text();
  };
  try {
    await request(DIALOGUE_TEXT.prompt);
    await request(scenario.turns[1].expect.lastUserMessage);
    await request(DIALOGUE_TEXT.task);
    const answering = request(dialogueAnswerPrompt(readDialogueRows(db, ids.parent)));
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'dialogue-pending-question');
    fixture.releaseBarrier('dialogue-pending-question');
    await answering;
    const resuming = request(DIALOGUE_TEXT.task, [
      {
        role: 'tool',
        tool_call_id: 'dialogue-ask-call',
        content: JSON.stringify({
          text: DIALOGUE_TEXT.answer,
          dialogue: { questionId: ids.question, runId: ids.run, subagentId: ids.worker, status: 'answered' },
        }),
      },
    ]);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'dialogue-answered-worker-resume');
    fixture.releaseBarrier('dialogue-answered-worker-resume');
    const submission = await resuming;
    const packets = submission
      .split('\n')
      .filter((line) => line.startsWith('data: {'))
      .map((line) => JSON.parse(line.slice(6)));
    const calls = packets.flatMap((packet) => packet.choices?.[0]?.delta?.tool_calls ?? []);
    expect(calls.find((call) => call.id)?.id).toBe('dialogue-submit-call');
    expect(calls.find((call) => call.function?.name)?.function.name).toBe('execute_tool');
    expect(JSON.parse(calls.map((call) => call.function?.arguments ?? '').join(''))).toEqual({ name: 'submit_result', args: { result: DIALOGUE_TEXT.worker } });
    expect(packets.some((packet) => packet.choices?.[0]?.finish_reason === 'tool_calls')).toBe(true);
    await request(scenario.turns[1].expect.lastUserMessage, [{ role: 'tool', content: DIALOGUE_TEXT.worker }]);
    await request(DIALOGUE_TEXT.prompt, [{ role: 'tool', content: DIALOGUE_TEXT.leader }]);
    fixture.assertComplete();
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(7);
  } finally {
    await fixture.close();
    db.close();
  }
});

test('SC14/17 wrong question UUID cannot dispatch an otherwise identical answer prompt', async () => {
  const db = database();
  const definition = dialogueTeamModelScenario(() => readDialogueRows(db, ids.parent));
  const answer = definition.turns[3];
  answer.match.after = [];
  const fixture = await startModelFixture({ scenario: { id: 'dialogue-negative-exact-id', dispatch: 'matched', turns: [answer] } });
  try {
    const wrong = dialogueAnswerPrompt({ ...readDialogueRows(db, ids.parent), questionId: '20000000-0000-4000-8000-000000000099' });
    const response = await fetch(fixture.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fixture-team-model', stream: true, messages: [{ role: 'user', content: wrong }] }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    await response.text();
    expect(fixture.events.some((event) => event.type === 'accepted')).toBe(false);
    expect(() => fixture.assertComplete()).toThrow();
  } finally {
    await fixture.close();
    db.close();
  }
});

test('SC14/17 fixture grants ask_parent explicitly through normal agent API before worker discovery', async () => {
  const writes: any[] = [];
  let tools = ['spawn_subagent_team', 'spawn_subagent', 'ask_parent', 'submit_result'].map((name, index) => ({ id: `tool-${index}`, name }));
  const client = {
    toolRouter: { queryTools: { query: async () => tools } },
    agentRouter: {
      updateAgent: {
        mutate: async (input: any) => {
          writes.push(input);
          return input;
        },
      },
    },
  };
  expect(await grantDialogueTools(client, 'fixture-agent')).toEqual(['spawn_subagent_team', 'spawn_subagent', 'ask_parent', 'submit_result']);
  expect(writes).toEqual([
    {
      id: 'fixture-agent',
      toolCallPermissions: [
        { kind: 'tool', toolId: 'tool-0' },
        { kind: 'tool', toolId: 'tool-1' },
        { kind: 'tool', toolId: 'tool-2' },
        { kind: 'tool', toolId: 'tool-3' },
      ],
    },
  ]);
  tools = tools.filter((tool) => tool.name !== 'ask_parent');
  await expect(grantDialogueTools(client, 'fixture-agent')).rejects.toThrow('ask_parent');
  expect(writes).toHaveLength(1);
});
