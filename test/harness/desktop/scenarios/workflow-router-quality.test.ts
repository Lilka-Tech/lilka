import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import path from 'node:path';
import { streamText } from 'ai';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { RouterModelFactory } from '@/server/lilka/models/domain/services/router-model.factory';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { startModelFixture } from '../fixtures/model-http';
import {
  assertRouterDatabaseOracle,
  assertWorkflowDatabaseOracle,
  ROUTER_TEXT,
  routerQualityModelScenario,
  WORKFLOW_TEXT,
  workflowQualityModelScenario,
} from './workflow-router-quality.mjs';

test('SC36 strict workflow script binds real step identities and requires acknowledged routing tools', async () => {
  const scenario = workflowQualityModelScenario({ secondStepId: 'actual-second', finalStepId: 'actual-final' });
  const fixture = await startModelFixture({ scenario });
  try {
    for (const [index, turn] of scenario.turns.entries()) {
      const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: turn.expect.model,
          stream: true,
          messages: [{ role: 'user', content: index ? WORKFLOW_TEXT.first : WORKFLOW_TEXT.input }],
          tools: [{ type: 'function', function: { name: 'send_task' } }],
        }),
      });
      const reading = response.text();
      await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === turn.id);
      fixture.releaseBarrier(index ? 'workflow-second-held' : 'workflow-first-held');
      const body = await reading;
      expect(response.status).toBe(200);
      expect(body).toContain(index ? 'actual-final' : 'actual-second');
      expect(body).toContain('send_task');
    }
    expect(() => scenario.turns[0].expect.validate!({ messages: [{ role: 'user', content: WORKFLOW_TEXT.input }], tools: [] } as any)).toThrow(
      'WORKFLOW_SEND_TASK_NOT_EXPOSED',
    );
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});

test('SC37 packaged Router script executes through actual SDK factory, concrete admission and strict judge/synthesis context', async () => {
  const fixture = await startModelFixture({ scenario: routerQualityModelScenario() });
  try {
    const ids = Array.from({ length: 4 }, (_, i) => `12000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    const names = ['fixture-router-candidate-1', 'fixture-router-candidate-2', 'fixture-router-judge', 'fixture-router-synthesis'];
    const provider = { id: '22000000-0000-4000-8000-000000000001', name: 'fixture-http', baseUrl: fixture.baseUrl, apiKey: 'fixture-only', authFields: [] };
    const models = ids.map((id, i) => ({ id, name: names[i], provider, interactionKind: 'generative', contextWindow: 32768 }));
    const router = {
      id: '32000000-0000-4000-8000-000000000001',
      name: 'fixture-router',
      routerConfig: {
        version: 1,
        candidates: ids.slice(0, 2).map((id) => ({ type: 'model', id })),
        decisionModel: { type: 'model', id: ids[2] },
        synthesisModel: { type: 'model', id: ids[3] },
        mode: 'synthesize',
        criteria: 'Preserve both deterministic fixture candidate results.',
        timeoutMs: 60000,
        decisionTimeoutMs: 60000,
        maxOutputTokens: 1024,
      },
    };
    const factory = new RouterModelFactory({ findById: async () => router, findByIds: async () => models } as never),
      http = new CustomOpenAiCompatibleProviderFactory();
    const model = await factory.resolve({ id: router.id } as never, (input) =>
      http.create({ modelName: input.name, providerName: input.provider.name, baseUrl: input.provider.baseUrl, apiKey: input.provider.apiKey, authFields: [] }),
    );
    const admission = new ExecutionAdmission({ desktop: 1, provider: 1, team: 1, queued: 8 });
    const result = streamText({
      model: admittedLanguageModel(model as object, { team: 'router-root', provider: 'composite-router' }, admission) as never,
      prompt: ROUTER_TEXT.input,
      maxRetries: 0,
    });
    const text = result.text;
    for (const id of ['candidate-1', 'candidate-2', 'judge', 'synthesis']) {
      await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === id);
      expect(admission.snapshot().providers).toEqual({ [provider.id]: 1 });
      fixture.releaseBarrier(`router-${id}-held`);
    }
    expect(await text).toBe(ROUTER_TEXT.final);
    expect((await result.providerMetadata).router).toMatchObject({ action: 'synthesize', candidateIds: ['candidate-1', 'candidate-2'] });
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});

function privateDb(name: string) {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const file = path.join(process.env.LILKA_DATA_DIR, name);
  return { file, db: new Database(file) };
}
test('SC36 independent SQLite oracle rejects a routing request without its correlated successful runtime result', async () => {
  const { file, db } = privateDb('workflow-golden.sqlite');
  const seed = { agencyId: 'agency', projectId: 'project', providerId: 'provider', firstStepId: 'step1', secondStepId: 'step2', finalStepId: 'final' };
  db.exec(
    'CREATE TABLE task_entity(id TEXT,agencyId TEXT,projectId TEXT,status TEXT,input TEXT,output TEXT,stepExecutions TEXT,terminalOutcome TEXT); CREATE TABLE message_entity(id TEXT,taskId TEXT,role TEXT,stepId TEXT,content TEXT,streamParts TEXT,modelCallId TEXT); CREATE TABLE execution_trace_entity(id TEXT,taskId TEXT,status TEXT); CREATE TABLE execution_model_call_entity(id TEXT,executionId TEXT,stepId TEXT,status TEXT,sentAt TEXT); CREATE TABLE execution_admission_state(requestId TEXT,teamId TEXT,providerId TEXT,state TEXT)',
  );
  db.query('INSERT INTO task_entity VALUES (?,?,?,?,?,?,?,?)').run(
    'task',
    'agency',
    'project',
    'completed',
    WORKFLOW_TEXT.input,
    `[concluído] ${WORKFLOW_TEXT.final}`,
    JSON.stringify([
      { stepId: 'step1', status: 'completed' },
      { stepId: 'step2', status: 'completed' },
    ]),
    JSON.stringify({ status: 'completed' }),
  );
  db.exec("INSERT INTO execution_trace_entity VALUES ('trace','task','completed')");
  const parts = (id: string, target: string) => [
    { type: 'tool-call', toolName: 'send_task', toolCallId: id, input: { targetStepId: target } },
    { type: 'tool-result', toolName: 'send_task', toolCallId: id, output: { success: true, targetStepId: target } },
  ];
  for (const [step, target, text] of [
    ['step1', 'step2', WORKFLOW_TEXT.first],
    ['step2', 'final', WORKFLOW_TEXT.final],
  ]) {
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(`user-${step}`, 'task', 'user', step, JSON.stringify('fixture input'), null, null);
    db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?)').run(
      `assistant-${step}`,
      'task',
      'assistant',
      step,
      JSON.stringify(text),
      JSON.stringify(parts(`tool-${step}`, target)),
      `call-${step}`,
    );
    db.query('INSERT INTO execution_model_call_entity VALUES (?,?,?,?,?)').run(`call-${step}`, 'trace', step, 'completed', '2026-10-21T00:00:00Z');
    db.query('INSERT INTO execution_admission_state VALUES (?,?,?,?)').run(`admission-${step}`, `user-${step}`, 'provider', 'suspended');
  }
  try {
    expect(await assertWorkflowDatabaseOracle(file, seed)).toMatchObject({ status: 'completed', completedSteps: ['step1', 'step2'] });
    for (const invalid of [WORKFLOW_TEXT.final, `[falha] ${WORKFLOW_TEXT.final}`]) {
      db.query('UPDATE task_entity SET output=? WHERE id=?').run(invalid, 'task');
      await expect(assertWorkflowDatabaseOracle(file, seed)).rejects.toThrow('WORKFLOW_TERMINAL_OUTCOME_MISMATCH');
    }
    db.query('UPDATE task_entity SET output=? WHERE id=?').run(`[concluído] ${WORKFLOW_TEXT.final}`, 'task');
    const broken = parts('tool-step2', 'final');
    broken[1].output!.success = false;
    db.query('UPDATE message_entity SET streamParts=? WHERE id=?').run(JSON.stringify(broken), 'assistant-step2');
    await expect(assertWorkflowDatabaseOracle(file, seed)).rejects.toThrow('WORKFLOW_SEND_TASK_NOT_ACKNOWLEDGED');
  } finally {
    db.close();
  }
});

test('SC37 independent SQLite oracle requires four concrete admissions and one honest aggregate trace', async () => {
  const { file, db } = privateDb('router-golden.sqlite');
  const seed = { routerConversationId: 'chat', routerModelId: 'router', providerId: 'provider', candidateModelIds: ['model1', 'model2'] };
  db.exec(
    'CREATE TABLE conversation_generation_run_entity(id TEXT,conversationId TEXT,status TEXT); CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,providerMetadata TEXT,modelCallId TEXT); CREATE TABLE execution_trace_entity(id TEXT,conversationId TEXT,generationRunId TEXT,status TEXT); CREATE TABLE execution_model_call_entity(id TEXT,executionId TEXT,modelId TEXT,status TEXT,sentAt TEXT); CREATE TABLE execution_admission_state(requestId TEXT,teamId TEXT,providerId TEXT,state TEXT)',
  );
  db.exec(
    "INSERT INTO conversation_generation_run_entity VALUES ('run','chat','completed'); INSERT INTO execution_trace_entity VALUES ('trace','chat','run','completed'); INSERT INTO execution_model_call_entity VALUES ('call','trace','router','completed','2026-10-21T00:00:00Z')",
  );
  const metadata = {
    router: {
      action: 'synthesize',
      candidateIds: ['candidate-1', 'candidate-2'],
      calls: [
        { role: 'candidate', modelId: 'model1', status: 'completed' },
        { role: 'candidate', modelId: 'model2', status: 'completed' },
        { role: 'decision', status: 'completed' },
        { role: 'synthesis', status: 'completed' },
      ],
    },
  };
  db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?,?)').run(
    'user',
    'chat',
    'user',
    JSON.stringify(ROUTER_TEXT.input),
    'completed',
    'run',
    null,
    null,
  );
  db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?,?,?)').run(
    'assistant',
    'chat',
    'assistant',
    JSON.stringify(ROUTER_TEXT.final),
    'completed',
    'run',
    JSON.stringify(metadata),
    'call',
  );
  for (let i = 0; i < 4; i++) db.query('INSERT INTO execution_admission_state VALUES (?,?,?,?)').run(`admission${i}`, 'run', 'provider', 'suspended');
  try {
    expect((await assertRouterDatabaseOracle(file, seed)).engineCalls).toHaveLength(4);
    db.exec("UPDATE execution_admission_state SET providerId='custom-router-provider' WHERE requestId='admission0'");
    await expect(assertRouterDatabaseOracle(file, seed)).rejects.toThrow('ROUTER_CONCRETE_PROVIDER_ADMISSION_MISSING');
    db.exec("UPDATE execution_admission_state SET providerId='provider'");
    db.query('UPDATE message_entity SET content=? WHERE id=?').run(JSON.stringify(ROUTER_TEXT.first), 'assistant');
    await expect(assertRouterDatabaseOracle(file, seed)).rejects.toThrow('ROUTER_CANONICAL_SYNTHESIS_MISMATCH');
  } finally {
    db.close();
  }
});

test('SC36 selected output DIV requires exact terminal value and selected task route', async () => {
  const { Window } = await import('happy-dom');
  const { workflowTerminalUiMatches } = await import('./workflow-router-quality.mjs');
  const window = new Window({ url: 'http://127.0.0.1/#/projects/p/work?task=task-1' });
  const previousDocument = globalThis.document,
    previousLocation = globalThis.location;
  Object.assign(globalThis, { document: window.document, location: window.location });
  try {
    window.document.body.innerHTML = '<section><div>Output</div><div></div></section>';
    const field = window.document.querySelector('section')!.lastElementChild!;
    Object.defineProperty(field, 'getClientRects', { value: () => [{}] });
    const expected = `[concluído] ${WORKFLOW_TEXT.final}`;
    field.textContent = expected;
    expect(workflowTerminalUiMatches({ expected, taskId: 'task-1' })).toBe(true);
    expect(workflowTerminalUiMatches({ expected, taskId: 'other' })).toBe(false);
    for (const invalid of [WORKFLOW_TEXT.final, expected + ' extra', '[falha] ' + WORKFLOW_TEXT.final]) {
      field.textContent = invalid;
      expect(workflowTerminalUiMatches({ expected, taskId: 'task-1' })).toBe(false);
    }
  } finally {
    Object.assign(globalThis, { document: previousDocument, location: previousLocation });
    window.happyDOM.abort();
  }
});
