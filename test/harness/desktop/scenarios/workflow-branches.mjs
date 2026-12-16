import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedWorkflowQuality } from '../fixtures/datasets/workflow-router-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { until } from './local-campaign-utils.mjs';
import { workflowTerminalUiMatches } from './workflow-router-quality.mjs';

const handoff = (id, target, instruction) => ({
  toolCall: { index: 0, id, name: 'send_task', arguments: JSON.stringify({ targetStepId: target, instruction, label: 'concluído' }) },
});
/** Branching uses existing allowedNextStepIds + actual send_task selection, not
 * an invented stepKind/condition field absent from the public DTO. */
export async function seedWorkflowBranches(args) {
  const seeded = await seedWorkflowQuality(args),
    { client } = args;
  const model = await client.modelRouter.createModel.mutate({
    providerId: seeded.providerId,
    name: 'fixture-workflow-right',
    supportsTools: true,
    supportsStreaming: true,
    contextWindow: 32768,
  });
  const agent = await client.agentRouter.createAgent.mutate({
    name: 'Fixture right branch',
    type: 'internal',
    scopeType: 'project',
    scopeProjectId: seeded.projectId,
    modelId: model.id,
    executionSequence: [{ type: 'model', id: model.id }],
    systemPrompt: 'Use only the authorized final route.',
    toolCallPermissions: [],
    knowledgeLabIds: [],
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    injectProjectMemory: false,
    injectUserMemory: false,
    fallbackModelIds: [],
    fallbackAcpProviderIds: [],
  });
  const right = await client.stationRouter.createStation.mutate({
    agencyId: seeded.agencyId,
    agentId: agent.id,
    name: 'Fixture right branch',
    stepKind: 'normal',
    maxRetries: 1,
  });
  await client.stationRouter.updateStation.mutate({ id: seeded.firstStepId, allowedNextStepIds: [seeded.secondStepId, right.id] });
  await client.stationRouter.updateStation.mutate({ id: right.id, allowedNextStepIds: [seeded.finalStepId] });
  return { ...seeded, rightStepId: right.id };
}
export function workflowBranchScript(ids) {
  return {
    id: 'two-conditional-task-paths',
    dispatch: 'matched',
    turns: ['LEFT', 'RIGHT']
      .flatMap((branch, index) => [
        {
          id: `choose-${branch}`,
          match: { model: 'fixture-model', ...(index ? { after: ['finish-LEFT'] } : {}) },
          expect: {
            model: 'fixture-model',
            stream: true,
            validate(request) {
              if (!JSON.stringify(request.messages).includes(`CHOOSE_${branch}_ONLY`)) throw Error('BRANCH_CONDITION_CONTEXT_MISSING');
            },
          },
          chunks: [
            { text: `BRANCH_CHOICE_${branch}` },
            handoff(`route-${branch}`, branch === 'LEFT' ? ids.secondStepId : ids.rightStepId, `BRANCH_CHOICE_${branch}`),
          ],
          finishReason: 'tool_calls',
        },
        {
          id: `finish-${branch}`,
          match: { model: branch === 'LEFT' ? 'fixture-workflow-step-2' : 'fixture-workflow-right', after: [`choose-${branch}`] },
          expect: {
            model: branch === 'LEFT' ? 'fixture-workflow-step-2' : 'fixture-workflow-right',
            stream: true,
            validate(request) {
              if (!JSON.stringify(request.messages).includes(`BRANCH_CHOICE_${branch}`)) throw Error('BRANCH_PREDECESSOR_LOST');
            },
          },
          chunks: [{ text: `BRANCH_FINAL_${branch}` }, handoff(`final-${branch}`, ids.finalStepId, `BRANCH_FINAL_${branch}`)],
          finishReason: 'tool_calls',
        },
      ])
      .concat([
        {
          id: 'cancel-held',
          match: { model: 'fixture-model', after: ['finish-RIGHT'] },
          expect: {
            model: 'fixture-model',
            stream: true,
            validate(request) {
              if (!JSON.stringify(request.messages).includes('CANCEL_BRANCH_BEFORE_HANDOFF')) throw Error('BRANCH_CANCEL_CONTEXT_MISSING');
            },
          },
          chunks: [
            { barrier: 'branch-cancel-before-handoff' },
            { text: 'FORBIDDEN_CANCEL_BRANCH_RESULT' },
            handoff('forbidden-cancel-route', ids.secondStepId, 'FORBIDDEN_AFTER_CANCEL'),
          ],
          finishReason: 'tool_calls',
          expectedOutcome: 'cancelled',
        },
      ]),
  };
}
export async function assertWorkflowBranchSql(databasePath, { taskId, chosenStepId, forbiddenStepId, firstStepId, finalStepId, branch, providerId }) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const task = db.query('SELECT status,output,stepExecutions,terminalOutcome FROM task_entity WHERE id=?').get(taskId);
    if (
      JSON.parse(task.terminalOutcome ?? 'null')?.status !== 'completed' ||
      task.status !== 'completed' ||
      task.output !== `[concluído] BRANCH_FINAL_${branch}`
    )
      throw Error('BRANCH_TERMINAL_MISMATCH');
    const records = JSON.parse(task.stepExecutions ?? '[]');
    for (const id of [firstStepId, chosenStepId])
      if (records.filter((row) => row.stepId === id && row.status === 'completed').length !== 1) throw Error('BRANCH_EXPECTED_STEP_MISSING');
    if (records.some((row) => row.stepId === forbiddenStepId)) throw Error('FORBIDDEN_BRANCH_EXECUTED');
    const messages = db.query("SELECT stepId FROM message_entity WHERE taskId=? AND role='assistant'").all(taskId);
    if (messages.length !== 2 || messages.some((row) => row.stepId === forbiddenStepId)) throw Error('BRANCH_EXTRA_MODEL_EXECUTOR');
    const admission = db
      .query("SELECT a.state,a.providerId FROM execution_admission_state a JOIN message_entity m ON m.id=a.teamId WHERE m.taskId=? AND m.role='user'")
      .all(taskId);
    if (admission.length !== 2 || admission.some((row) => row.state !== 'suspended' || row.providerId !== providerId))
      throw Error('BRANCH_PROVIDER_ADMISSION_NOT_RELEASED');
    return { status: 'passed', taskId, branch, executedSteps: records.map((row) => row.stepId), modelResults: 2 };
  } finally {
    db.close();
  }
}

export async function createWorkflowTaskThroughUi(page, seeded, prompt) {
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
  await input.waitFor({ state: 'visible', timeout: 30000 });
  await input.fill(prompt);
  await dialog
    .getByRole('button', { name: /^(Run task|Executar a tarefa|Executar tarefa|Run|Rodar)$/i })
    .last()
    .click();
}
export async function readUniqueWorkflowTask(databasePath, agencyId, input) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const rows = db.query('SELECT id,status FROM task_entity WHERE agencyId=? AND input=?').all(agencyId, input);
    if (rows.length !== 1) throw Error('WORKFLOW_UNIQUE_UI_TASK_REQUIRED');
    return rows[0];
  } finally {
    db.close();
  }
}
export async function verifyWorkflowBranches(context, registerFixture) {
  const { client, page, environment, signal } = context;
  const scenario = workflowBranchScript({ secondStepId: 'unbound', rightStepId: 'unbound', finalStepId: 'unbound' }),
    fixture = await startModelFixture({ scenario });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'workflow-branches');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedWorkflowBranches({ client, workspace, modelFixture: fixture }),
    bound = workflowBranchScript(seeded);
  for (let index = 0; index < scenario.turns.length; index++) scenario.turns[index].chunks = bound.turns[index].chunks;
  const branches = [];
  for (const branch of ['LEFT', 'RIGHT']) {
    const prompt = `CHOOSE_${branch}_ONLY`;
    await createWorkflowTaskThroughUi(page, seeded, prompt);
    const task = await until(() => readUniqueWorkflowTask(environment.env.LILKA_DATABASE_PATH, seeded.agencyId, prompt), signal);
    const result = await until(
      () =>
        assertWorkflowBranchSql(environment.env.LILKA_DATABASE_PATH, {
          taskId: task.id,
          chosenStepId: branch === 'LEFT' ? seeded.secondStepId : seeded.rightStepId,
          forbiddenStepId: branch === 'LEFT' ? seeded.rightStepId : seeded.secondStepId,
          firstStepId: seeded.firstStepId,
          finalStepId: seeded.finalStepId,
          branch,
          providerId: seeded.providerId,
        }),
      signal,
    );
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?view=agencies&agency=${seeded.agencyId}&task=${task.id}`);
    await page.waitForFunction(workflowTerminalUiMatches, { expected: `[concluído] BRANCH_FINAL_${branch}`, taskId: task.id }, { timeout: 30000 });
    branches.push(result);
  }
  const cancelPrompt = 'CANCEL_BRANCH_BEFORE_HANDOFF';
  await createWorkflowTaskThroughUi(page, seeded, cancelPrompt);
  const cancelledTask = await until(() => readUniqueWorkflowTask(environment.env.LILKA_DATABASE_PATH, seeded.agencyId, cancelPrompt), signal);
  await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'branch-cancel-before-handoff');
  await client.taskRouter.cancelTask.mutate({ id: cancelledTask.id });
  await fixture.waitForEvent((event) => event.type === 'cancelled' && event.turnId === 'cancel-held');
  const cancellation = await until(() => assertWorkflowCancellationSql(environment.env.LILKA_DATABASE_PATH, cancelledTask.id), signal);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  if (fixture.events.some((event) => event.type === 'unexpected')) throw Error('BRANCH_CANCEL_REDISPATCH');
  fixture.assertComplete();
  if (fixture.events.filter((event) => event.type === 'accepted').length !== 5) throw Error('WORKFLOW_BRANCH_EXTRA_DISPATCH');
  const report = {
    status: 'passed',
    scenario: 'workflow-branch',
    branches,
    cancellation,
    requests: 5,
    selection: 'actual send_task with declared allowedNextStepIds',
  };
  await writeFile(path.join(environment.paths.artifacts, 'workflow-branches.json'), JSON.stringify(report, null, 2));
  return report;
}

export async function assertWorkflowCancellationSql(databasePath, taskId) {
  const { Database } = await import('bun:sqlite'),
    db = new Database(databasePath, { readonly: true });
  try {
    const task = db.query('SELECT status,terminalOutcome,stepExecutions FROM task_entity WHERE id=?').get(taskId);
    if (task?.status !== 'cancelled' || JSON.parse(task.terminalOutcome ?? 'null')?.status !== 'cancelled') throw Error('BRANCH_CANCEL_NOT_TERMINAL');
    const assistants = db.query("SELECT content,stepId FROM message_entity WHERE taskId=? AND role='assistant'").all(taskId);
    if (assistants.some((row) => String(row.content).includes('FORBIDDEN_'))) throw Error('BRANCH_POST_CANCEL_EFFECT');
    const admission = db.query('SELECT a.state FROM execution_admission_state a JOIN message_entity m ON m.id=a.teamId WHERE m.taskId=?').all(taskId);
    if (!admission.length || admission.some((row) => !['suspended', 'cancelled', 'failed'].includes(row.state)))
      throw Error('BRANCH_CANCEL_ADMISSION_RETAINED');
    return { status: 'cancelled', taskId, admissionRows: admission.length };
  } finally {
    db.close();
  }
}
