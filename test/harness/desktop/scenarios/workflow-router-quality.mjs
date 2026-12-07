import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedRouterQuality, seedWorkflowQuality } from '../fixtures/datasets/workflow-router-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { messageText } from './quality-smoke.mjs';

export const WORKFLOW_TEXT = Object.freeze({
  input: 'WORKFLOW_FIXTURE_INPUT',
  first: 'WORKFLOW_FIXTURE_STEP_ONE_RESULT',
  final: 'WORKFLOW_FIXTURE_FINAL_RESULT',
});
export const ROUTER_TEXT = Object.freeze({
  input: 'ROUTER_FIXTURE_REQUEST',
  first: 'ROUTER_PRIVATE_CANDIDATE_ONE',
  second: 'ROUTER_PRIVATE_CANDIDATE_TWO',
  final: 'ROUTER_FIXTURE_FINAL_SYNTHESIS',
});
const tool = (id, targetStepId, instruction, label) => ({
  toolCall: { index: 0, id, name: 'send_task', arguments: JSON.stringify({ instruction, targetStepId, ...(label ? { label } : {}) }) },
});
const requireText = (request, expected) => {
  if (!JSON.stringify(request.messages).includes(expected)) throw new Error(`FIXTURE_REQUEST_EVIDENCE_MISSING:${expected}`);
};
export function workflowQualityModelScenario({ secondStepId = 'UNBOUND_SECOND_STEP', finalStepId = 'UNBOUND_FINAL_STEP' } = {}) {
  return {
    id: 'real-workflow-two-step',
    dispatch: 'matched',
    turns: [
      {
        id: 'first-step',
        match: { model: 'fixture-model' },
        expect: {
          model: 'fixture-model',
          stream: true,
          validate(request) {
            requireText(request, WORKFLOW_TEXT.input);
            if (!request.tools?.some((tool) => tool.function?.name === 'send_task')) throw new Error('WORKFLOW_SEND_TASK_NOT_EXPOSED');
          },
        },
        chunks: [{ barrier: 'workflow-first-held' }, { text: WORKFLOW_TEXT.first }, tool('workflow-first-handoff', secondStepId, WORKFLOW_TEXT.first)],
        finishReason: 'tool_calls',
      },
      {
        id: 'second-step',
        match: { model: 'fixture-workflow-step-2', after: ['first-step'] },
        expect: {
          model: 'fixture-workflow-step-2',
          stream: true,
          validate(request) {
            requireText(request, WORKFLOW_TEXT.first);
            if (!request.tools?.some((tool) => tool.function?.name === 'send_task')) throw new Error('WORKFLOW_SEND_TASK_NOT_EXPOSED');
          },
        },
        chunks: [
          { barrier: 'workflow-second-held' },
          { text: WORKFLOW_TEXT.final },
          tool('workflow-final-handoff', finalStepId, WORKFLOW_TEXT.final, 'concluído'),
        ],
        finishReason: 'tool_calls',
      },
    ],
  };
}
export function routerQualityModelScenario() {
  return {
    id: 'real-router-two-candidates-judge-synthesis',
    dispatch: 'matched',
    turns: [
      ...[1, 2].map((index) => ({
        id: `candidate-${index}`,
        match: { model: `fixture-router-candidate-${index}` },
        expect: { model: `fixture-router-candidate-${index}`, stream: false, lastUserMessage: ROUTER_TEXT.input },
        chunks: [{ barrier: `router-candidate-${index}-held` }, { text: index === 1 ? ROUTER_TEXT.first : ROUTER_TEXT.second }],
      })),
      {
        id: 'judge',
        match: { model: 'fixture-router-judge', after: ['candidate-1', 'candidate-2'] },
        expect: {
          model: 'fixture-router-judge',
          stream: false,
          validate(request) {
            const state = JSON.parse(request.messages.findLast((message) => message.role === 'user')?.content);
            if (state.mode !== 'synthesize' || state.criteria !== 'Preserve both deterministic fixture candidate results.' || state.candidates?.length !== 2)
              throw new Error('ROUTER_JUDGE_STATE_INVALID');
            for (const [index, text] of [ROUTER_TEXT.first, ROUTER_TEXT.second].entries())
              if (
                state.candidates[index].id !== `candidate-${index + 1}` ||
                state.candidates[index].content
                  .filter((part) => part.type === 'text')
                  .map((part) => part.text)
                  .join('') !== text
              )
                throw new Error('ROUTER_JUDGE_CANDIDATE_EVIDENCE');
            requireText(request, ROUTER_TEXT.input);
          },
        },
        chunks: [{ barrier: 'router-judge-held' }, { text: JSON.stringify({ action: 'synthesize', candidateIds: ['candidate-1', 'candidate-2'] }) }],
      },
      {
        id: 'synthesis',
        match: { model: 'fixture-router-synthesis', after: ['judge'] },
        expect: {
          model: 'fixture-router-synthesis',
          stream: true,
          validate(request) {
            for (const text of Object.values(ROUTER_TEXT).slice(0, 3)) requireText(request, text);
            if (request.tools?.length) throw new Error('ROUTER_SYNTHESIS_UNEXPECTED_TOOLS');
          },
        },
        chunks: [{ barrier: 'router-synthesis-held' }, { text: ROUTER_TEXT.final }],
      },
    ],
  };
}
async function eventually(operation, signal, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? new Error('WORKFLOW_ROUTER_ORACLE_DEADLINE');
}
const parsed = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

export async function assertWorkflowDatabaseOracle(databasePath, seeded) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const tasks = db
      .query('SELECT id,agencyId,projectId,status,input,output,stepExecutions,terminalOutcome FROM task_entity WHERE agencyId=? AND input=?')
      .all(seeded.agencyId, WORKFLOW_TEXT.input);
    if (tasks.length !== 1) throw new Error('WORKFLOW_EXPECTED_ONE_UI_TASK');
    const task = tasks[0];
    if (
      task.projectId !== seeded.projectId ||
      task.status !== 'completed' ||
      task.output !== `[concluído] ${WORKFLOW_TEXT.final}` ||
      parsed(task.terminalOutcome)?.status !== 'completed'
    )
      throw new Error(
        `WORKFLOW_TERMINAL_OUTCOME_MISMATCH:${JSON.stringify({ projectId: task.projectId, status: task.status, output: String(task.output).slice(0, 512), terminalOutcome: String(task.terminalOutcome).slice(0, 2048) })}`,
      );
    const records = parsed(task.stepExecutions) ?? [];
    for (const stepId of [seeded.firstStepId, seeded.secondStepId])
      if (records.filter((record) => record.stepId === stepId && record.status === 'completed').length !== 1)
        throw new Error('WORKFLOW_STEP_COMPLETION_MISSING');
    if (records.some((record) => record.status === 'failed' || record.status === 'running')) throw new Error('WORKFLOW_NONTERMINAL_STEP_RETAINED');
    const assistants = db
      .query("SELECT id,stepId,content,streamParts,modelCallId FROM message_entity WHERE taskId=? AND role='assistant' ORDER BY rowid")
      .all(task.id);
    if (assistants.length !== 2) throw new Error('WORKFLOW_EXPECTED_TWO_STEP_RESULTS');
    for (const [stepId, targetId, text] of [
      [seeded.firstStepId, seeded.secondStepId, WORKFLOW_TEXT.first],
      [seeded.secondStepId, seeded.finalStepId, WORKFLOW_TEXT.final],
    ]) {
      const rows = assistants.filter((message) => message.stepId === stepId);
      if (rows.length !== 1 || messageText(rows[0]) !== text) throw new Error('WORKFLOW_EXACT_STEP_RESULT_MISMATCH');
      const parts = parsed(rows[0].streamParts) ?? [];
      const calls = parts.filter((part) => part.type === 'tool-call' && part.toolName === 'send_task');
      if (calls.length !== 1 || calls[0].input?.targetStepId !== targetId) throw new Error('WORKFLOW_SEND_TASK_CALL_IDENTITY');
      const result = parts.find((part) => part.type === 'tool-result' && part.toolCallId === calls[0].toolCallId && part.toolName === 'send_task');
      if (parsed(result?.output)?.success !== true || parsed(result?.output)?.targetStepId !== targetId) throw new Error('WORKFLOW_SEND_TASK_NOT_ACKNOWLEDGED');
    }
    const traces = db.query('SELECT id,status FROM execution_trace_entity WHERE taskId=?').all(task.id);
    if (traces.length !== 1 || traces[0].status !== 'completed') throw new Error('WORKFLOW_TRACE_NOT_COMPLETED');
    const calls = db.query('SELECT id,stepId,status,sentAt FROM execution_model_call_entity WHERE executionId=?').all(traces[0].id);
    if (
      calls.length !== 2 ||
      calls.some((call) => call.status !== 'completed' || !call.sentAt) ||
      assistants.some((message) => !calls.some((call) => call.id === message.modelCallId && call.stepId === message.stepId))
    )
      throw new Error('WORKFLOW_MODEL_CALL_CORRELATION');
    const admission = db
      .query(
        "SELECT a.requestId,a.teamId,a.providerId,a.state,m.stepId FROM execution_admission_state a JOIN message_entity m ON m.id=a.teamId WHERE m.taskId=? AND m.role='user'",
      )
      .all(task.id);
    if (admission.length !== 2 || admission.some((row) => row.providerId !== seeded.providerId || row.state !== 'suspended'))
      throw new Error('WORKFLOW_PROVIDER_ADMISSION_NOT_RELEASED');
    return {
      taskId: task.id,
      projectId: task.projectId,
      agencyId: task.agencyId,
      status: task.status,
      output: task.output,
      completedSteps: records.filter((record) => record.status === 'completed').map((record) => record.stepId),
      messageIds: assistants.map((message) => message.id),
      traceId: traces[0].id,
      modelCallIds: calls.map((call) => call.id),
      admission,
    };
  } finally {
    db.close();
  }
}
export async function assertRouterDatabaseOracle(databasePath, seeded) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const runs = db.query('SELECT id,status FROM conversation_generation_run_entity WHERE conversationId=?').all(seeded.routerConversationId);
    const messages = db
      .query('SELECT id,role,content,lifecycleStatus,generationRunId,providerMetadata,modelCallId FROM message_entity WHERE conversationId=? ORDER BY rowid')
      .all(seeded.routerConversationId);
    if (runs.length !== 1 || runs[0].status !== 'completed') throw new Error('ROUTER_ROOT_RUN_NOT_COMPLETED');
    const assistants = messages.filter((message) => message.role === 'assistant');
    if (
      assistants.length !== 1 ||
      assistants[0].generationRunId !== runs[0].id ||
      assistants[0].lifecycleStatus !== 'completed' ||
      messageText(assistants[0]) !== ROUTER_TEXT.final
    )
      throw new Error('ROUTER_CANONICAL_SYNTHESIS_MISMATCH');
    if (
      messages.filter((message) => message.role === 'user').length !== 1 ||
      messages.some((message) => [ROUTER_TEXT.first, ROUTER_TEXT.second].some((text) => messageText(message).includes(text)))
    )
      throw new Error('ROUTER_DISCARDED_CANDIDATE_LEAK');
    const router = parsed(assistants[0].providerMetadata)?.router;
    if (
      router?.action !== 'synthesize' ||
      JSON.stringify(router.candidateIds) !== JSON.stringify(['candidate-1', 'candidate-2']) ||
      router.calls?.length !== 4 ||
      router.calls.some((call) => call.status !== 'completed') ||
      router.calls.filter((call) => call.role === 'candidate').length !== 2 ||
      router.calls.filter((call) => call.role === 'decision').length !== 1 ||
      router.calls.filter((call) => call.role === 'synthesis').length !== 1
    )
      throw new Error('ROUTER_PER_ENGINE_METADATA_MISSING');
    const candidates = router.calls.filter((call) => call.role === 'candidate');
    if (candidates.some((call) => !seeded.candidateModelIds.includes(call.modelId)) || new Set(candidates.map((call) => call.modelId)).size !== 2)
      throw new Error('ROUTER_CANDIDATE_MODEL_IDENTITY');
    const traces = db
      .query('SELECT id,status FROM execution_trace_entity WHERE conversationId=? AND generationRunId=?')
      .all(seeded.routerConversationId, runs[0].id);
    if (traces.length !== 1 || traces[0].status !== 'completed') throw new Error('ROUTER_TRACE_NOT_COMPLETED');
    const calls = db.query('SELECT id,modelId,status,sentAt FROM execution_model_call_entity WHERE executionId=?').all(traces[0].id);
    if (
      calls.length !== 1 ||
      calls[0].id !== assistants[0].modelCallId ||
      calls[0].modelId !== seeded.routerModelId ||
      calls[0].status !== 'completed' ||
      !calls[0].sentAt
    )
      throw new Error('ROUTER_AGGREGATE_MODEL_CALL_MISMATCH');
    const admissions = db
      .query('SELECT requestId,providerId,state FROM execution_admission_state WHERE teamId=? OR teamId=?')
      .all(runs[0].id, seeded.routerConversationId);
    if (admissions.length !== 4 || admissions.some((row) => row.providerId !== seeded.providerId || row.state !== 'suspended'))
      throw new Error('ROUTER_CONCRETE_PROVIDER_ADMISSION_MISSING');
    return { runId: runs[0].id, messageId: assistants[0].id, traceId: traces[0].id, aggregateModelCallId: calls[0].id, engineCalls: router.calls, admissions };
  } finally {
    db.close();
  }
}
async function runningSnapshot(databasePath, { providerId, conversationId, taskId, stepId, expected }) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const scope = conversationId
      ? db.query('SELECT id FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 1').get(conversationId)?.id
      : db.query("SELECT id FROM message_entity WHERE taskId=? AND stepId=? AND role='user' ORDER BY rowid DESC LIMIT 1").get(taskId, stepId)?.id;
    if (!scope) throw new Error('SC36_37_ADMISSION_SCOPE_NOT_READY');
    const rows = db
      .query("SELECT requestId,teamId,providerId,state FROM execution_admission_state WHERE (teamId=? OR teamId=?) AND state='running'")
      .all(scope, conversationId ?? scope);
    if (rows.length !== expected || rows.some((row) => row.providerId !== providerId)) throw new Error('SC36_37_CONCRETE_RUNNING_CAP_MISMATCH');
    return rows;
  } finally {
    db.close();
  }
}

export function workflowTerminalUiMatches({ expected, taskId }) {
  if (new URLSearchParams(location.hash.split('?')[1]).get('task') !== taskId) return false;
  const labels = [...document.querySelectorAll('div')].filter((node) => node.childElementCount === 0 && node.textContent === 'Output');
  if (labels.length !== 1) return false;
  const field = labels[0].nextElementSibling;
  return field?.tagName === 'DIV' && field.getClientRects().length > 0 && field.textContent === expected;
}

export async function verifyWorkflowQuality({ page, client, environment, signal, mark = () => {} }, registerFixture) {
  const scenario = workflowQualityModelScenario();
  const fixture = await startModelFixture({ scenario });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'workflow-quality');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedWorkflowQuality({ client, workspace, modelFixture: fixture });
  // Bind server-generated step identities before the first UI submission; no executor override is installed.
  const bound = workflowQualityModelScenario(seeded);
  for (let index = 0; index < 2; index++) scenario.turns[index].chunks = bound.turns[index].chunks;
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${seeded.projectId}/work?view=agencies&agency=${seeded.agencyId}`);
  await page
    .getByRole('button', { name: /^(Create task|Criar tarefa)$/i })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: /^(Create task|Criar tarefa)$/i });
  const input = dialog
    .getByPlaceholder(
      /Describe the task for the agency|Descreva a tarefa da agência|Context, command, or data for the task|Contexto, comando ou dados para a tarefa/i,
    )
    .first();
  await input.waitFor({ state: 'visible', timeout: 30_000 });
  await input.fill(WORKFLOW_TEXT.input);
  await dialog
    .getByRole('button', { name: /^(Run task|Executar a tarefa|Executar tarefa|Run|Rodar)$/i })
    .last()
    .click();
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  const { Database } = await import('bun:sqlite');
  let taskId;
  const admissions = [];
  for (const [id, stepId] of [
    ['first-step', seeded.firstStepId],
    ['second-step', seeded.secondStepId],
  ]) {
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === id, { timeoutMs: 30_000 });
    taskId = await eventually(() => {
      const db = new Database(databasePath, { readonly: true });
      try {
        const tasks = db.query('SELECT id FROM task_entity WHERE agencyId=? AND input=?').all(seeded.agencyId, WORKFLOW_TEXT.input);
        if (tasks.length !== 1) throw Error('WORKFLOW_UI_TASK_NOT_DURABLE');
        return tasks[0].id;
      } finally {
        db.close();
      }
    }, signal);
    admissions.push(await eventually(() => runningSnapshot(databasePath, { providerId: seeded.providerId, taskId, stepId, expected: 1 }), signal));
    fixture.releaseBarrier(id === 'first-step' ? 'workflow-first-held' : 'workflow-second-held');
  }
  const durable = await eventually(() => assertWorkflowDatabaseOracle(databasePath, seeded), signal);
  fixture.assertComplete();
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${seeded.projectId}/work?view=agencies&agency=${seeded.agencyId}&task=${taskId}`);
  // AgencyConversationExecutionPanel renders Output label + a sibling DIV
  // (not a textarea/Monaco model). Read the public DOM field in the selected route.
  await page.waitForFunction(workflowTerminalUiMatches, { expected: `[concluído] ${WORKFLOW_TEXT.final}`, taskId }, { timeout: 30_000 });
  mark('workflow-two-real-steps-durable');
  return { status: 'passed', durable, admissions, realUiTaskCreate: true, realRoutingToolResults: 2, httpRequests: 2, realModels: false, realAcps: false };
}
export async function verifyRouterQuality({ page, client, environment, signal, mark = () => {} }, registerFixture, { providerCap = 1 } = {}) {
  if (![1, 4].includes(providerCap)) throw new Error('ROUTER_FIXTURE_CAP_UNSUPPORTED');
  const fixture = await startModelFixture({ scenario: routerQualityModelScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'router-quality');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedRouterQuality({ client, workspace, modelFixture: fixture });
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${seeded.projectId}/work?conversation=${seeded.routerConversationId}`);
  const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
  await composer.waitFor({ state: 'visible', timeout: 30_000 });
  await composer.fill(ROUTER_TEXT.input);
  await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
  const databasePath = environment.env.LILKA_DATABASE_PATH,
    admissions = [];
  for (const group of providerCap === 1
    ? [['candidate-1'], ['candidate-2'], ['judge'], ['synthesis']]
    : [['candidate-1', 'candidate-2'], ['judge'], ['synthesis']]) {
    await Promise.all(group.map((id) => fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === id, { timeoutMs: 30_000 })));
    admissions.push(
      await eventually(
        () => runningSnapshot(databasePath, { providerId: seeded.providerId, conversationId: seeded.routerConversationId, expected: group.length }),
        signal,
      ),
    );
    for (const id of group) fixture.releaseBarrier(`router-${id}-held`);
  }
  await page.getByText(ROUTER_TEXT.final, { exact: true }).last().waitFor({ state: 'visible', timeout: 30_000 });
  const durable = await eventually(() => assertRouterDatabaseOracle(databasePath, seeded), signal);
  fixture.assertComplete();
  let active = 0,
    peak = 0;
  for (const event of fixture.events) {
    if (event.type === 'accepted') peak = Math.max(peak, ++active);
    if (event.type === 'completed') active--;
  }
  if (peak > providerCap || fixture.events.filter((event) => event.type === 'accepted').length !== 4) throw new Error('ROUTER_HTTP_ADMISSION_CAP_EXCEEDED');
  mark('router-all-concrete-boundaries-durable');
  return {
    status: 'passed',
    durable,
    admissions,
    providerCap,
    peakHttpRequests: peak,
    realUiSubmit: true,
    concreteEngines: 4,
    aggregateTraceModelCalls: 1,
    discardedDraftsInCanonical: false,
    realModels: false,
    realAcps: false,
  };
}
