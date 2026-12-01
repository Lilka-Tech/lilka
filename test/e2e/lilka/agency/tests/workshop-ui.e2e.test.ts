import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../agency-fixture';
import { sendTaskResponse, textResponse } from '../helpers/fixture-builders';

// Only provider/agent/workspace prerequisites and model transport are fixtures.
// Agencies, steps, arrows, skill files, Hooks and tasks are written through UI.
test.use({ browserName: 'firefox', headless: true, baseURL: 'http://localhost:5175', actionTimeout: 15_000 });
const server = () => readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
async function query<T>(procedure: string, input?: unknown): Promise<T> {
  const response = await fetch(`${server()}/trpc/${procedure}${input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`}`);
  expect(response.ok, await response.clone().text()).toBe(true);
  return (await response.json()).result.data;
}
async function prerequisite<T>(procedure: string, input: unknown): Promise<T> {
  const response = await fetch(`${server()}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  expect(response.ok, await response.clone().text()).toBe(true);
  return (await response.json()).result.data;
}
async function save<T>(page: Page, procedure: string, click: () => Promise<unknown>): Promise<T> {
  const pending = page.waitForResponse((response) => response.url().includes(`/trpc/${procedure}`) && response.request().method() === 'POST');
  await click();
  const response = await pending;
  const body = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body.result.data;
}
type Step = {
  id: string;
  name: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
  description: string;
  allowedNextStepIds: string[];
};
const steps = (agencyId: string) => query<Step[]>('stepRouter.queryStepsByAgency', agencyId);
const editor = (projectId: string, agencyId: string, section = 'flow') => `/projects/${projectId}/harness/workshop/agencies/${agencyId}/${section}`;

async function createAgency(page: Page, projectId: string, name: string) {
  await page.goto(`/projects/${projectId}/harness/workshop/agencies`);
  const agency = await save<{ id: string }>(page, 'agencyRouter.createAgency', () => page.getByRole('button', { name: 'Create Agency', exact: true }).click());
  await page.goto(editor(projectId, agency.id, 'details'));
  await page.getByRole('textbox', { name: 'Agency name', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Agency description', exact: true }).fill('Edited QA: agent, subagency, parallel workers and persisted completion.');
  await save(page, 'agencyRouter.updateAgency', () => page.getByRole('button', { name: 'Save settings', exact: true }).click());
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Agency name', exact: true })).toHaveValue(name);
  await page.goto(editor(projectId, agency.id, 'overview'));
  await save(page, 'agencyRouter.updateAgency', () => page.getByRole('checkbox', { name: /Run tasks in Lilka Cloud/ }).click());
  await expect.poll(async () => (await query<{ cloudEnabled: boolean }>('agencyRouter.queryAgencyById', { id: agency.id })).cloudEnabled).toBe(false);
  await page.goto(editor(projectId, agency.id));
  return agency.id;
}
async function addStep(page: Page, name: string, agentIds: string[], kind: 'agent' | 'subagency' | 'parallel' = 'agent', subAgencyId?: string) {
  const created = await save<Step>(page, 'stepRouter.createStep', () => page.getByRole('button', { name: 'Add step', exact: true }).click());
  const dialog = page.getByRole('dialog', { name: 'Step name', exact: true });
  await dialog.getByRole('textbox', { name: 'Step name', exact: true }).fill(name);
  if (kind === 'subagency') await dialog.getByRole('button', { name: 'Subagency', exact: true }).click();
  if (kind === 'parallel') {
    await dialog.getByRole('button', { name: 'Parallel execution', exact: true }).click();
    for (let index = 0; index < 2; index++) {
      await dialog
        .getByRole('textbox', { name: 'Responsibility', exact: true })
        .nth(index)
        .fill(index === 0 ? 'Check workspace' : 'Check scripts');
      await dialog.getByRole('combobox', { name: 'Assignee', exact: true }).nth(index).selectOption(agentIds[index]);
      await dialog.getByRole('textbox', { name: 'Specific instructions', exact: true }).nth(index).fill('Read-only QA worker; return evidence to the parent.');
    }
  } else await dialog.getByRole('combobox', { name: 'Assignee', exact: true }).selectOption(subAgencyId ?? agentIds[0]);
  await dialog
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill(`Edited instructions for ${name}. Preserve workspace; use send_task for transitions.`);
  await save(page, 'stepRouter.updateStep', () => dialog.getByRole('button', { name: 'Save step', exact: true }).click());
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  return created.id;
}
async function connect(page: Page, from: string, to: string) {
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  try {
    await page.getByRole('button', { name: `Create an arrow from ${from}`, exact: true }).dispatchEvent('dragstart', { dataTransfer: transfer });
    await page
      .getByRole('article')
      .filter({ has: page.getByText(to, { exact: true }) })
      .dispatchEvent('drop', { dataTransfer: transfer });
    await expect(page.getByRole('button', { name: `Remove connection from ${from} to ${to}`, exact: true })).toBeVisible();
  } finally {
    await transfer.dispose();
  }
}
const auditScript = `import sys,json\nfrom pathlib import Path\nroot=Path.cwd()\npackage=json.loads((root/'package.json').read_text())\nif sys.argv[1]=='fail': raise RuntimeError('QA_INTENTIONAL_FAILURE')\nwith (root/'hook-audit.jsonl').open('a') as output: output.write(json.dumps({'event':sys.argv[1],'scope':sys.argv[2],'package':package['name'],'cwd':str(root)})+'\\n')\nprint('QA hook executed: '+sys.argv[1])\n`;
async function createAuditSkill(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}/harness/resources/skills`);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('textbox', { name: 'Skill name', exact: true }).fill('qa-workshop-audit');
  await page.getByRole('textbox', { name: 'Skill description', exact: true }).fill('Validate workspace and record actual Hook executions.');
  const skill = await save<{ id: string }>(page, 'skillRouter.createSkill', () => page.getByRole('button', { name: 'Create skill', exact: true }).click());
  await page.goto(`/projects/${projectId}/harness/resources/skills?skill=${skill.id}`);
  await page.getByRole('button', { name: 'Expand section Skill files', exact: true }).click();
  await page.getByRole('textbox', { name: 'New skill file path', exact: true }).fill('scripts/audit.py');
  await page.getByRole('textbox', { name: 'Initial contents of the new skill file', exact: true }).fill(auditScript);
  await save(page, 'skillRouter.createSkillFile', () => page.getByRole('button', { name: 'Add file', exact: true }).click());
  await page.getByRole('button', { name: 'manifest.json', exact: true }).click();
  const manifest = {
    name: 'qa-workshop-audit',
    version: '1.0.0',
    scripts: [
      {
        name: 'audit',
        entrypoint: 'scripts/audit.py',
        arguments: [
          { name: 'event', type: 'string', required: true },
          { name: 'scope', type: 'string', required: true },
        ],
      },
    ],
  };
  await page.getByRole('textbox', { name: 'Content', exact: true }).fill(JSON.stringify(manifest));
  await save(page, 'skillRouter.updateSkillFile', () => page.getByRole('button', { name: 'Save file', exact: true }).click());
  return skill.id;
}
const scriptEvents = [
  'session_start',
  'session_end',
  'user_message_before',
  'user_message_after',
  'agent_message_before',
  'agent_message_after',
  'context_compression_after',
  'tool_calling_before',
  'tool_calling_after',
  'tool_calling_error',
];
async function scriptHook(page: Page, route: string, owner: 'project' | 'agent', event: string, skillId: string, args: string[]) {
  await page.goto(route);
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption(event);
  await expect(page.locator(`[data-hook-event-panel="${event}"]`)).toBeVisible();
  // Add rather than overwrite pre-existing/built-in definitions.
  const add = page.getByRole('button', { name: 'Add another action to this event', exact: true });
  if (await add.isVisible()) await add.click();
  const form = page.getByRole('region', { name: 'Hook and Action editor', exact: true }).last();
  await form.getByRole('combobox', { name: 'Action kind', exact: true }).selectOption('script');
  await form.getByRole('combobox', { name: / script$/ }).selectOption(`${skillId}:audit`);
  await form.getByRole('textbox', { name: / args$/ }).fill(JSON.stringify([args[0], 'draft']));
  await save(page, 'hookConfigurationRouter.createHook', () =>
    page
      .getByRole('button', { name: `Save ${owner} Hook`, exact: true })
      .last()
      .click(),
  );
  await page.reload();
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption(event);
  await expect(page.locator(`[data-hook-event-panel="${event}"]`)).toBeVisible();
  const saved = page
    .getByRole('region', { name: 'Hook and Action editor', exact: true })
    .filter({ has: page.getByRole('textbox', { name: / args$/ }) })
    .last();
  await saved.getByRole('textbox', { name: / args$/ }).fill(JSON.stringify(args));
  await save(page, 'hookConfigurationRouter.updateHook', () =>
    saved
      .locator('..')
      .getByRole('button', { name: `Save ${owner} Hook`, exact: true })
      .click(),
  );
  await page.reload();
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption(event);
  await expect(page.locator(`[data-hook-event-panel="${event}"]`)).toBeVisible();
  await expect(page.getByRole('textbox', { name: / args$/ }).last()).toHaveValue(JSON.stringify(args));
}
async function compressionHook(page: Page, route: string, owner: 'project' | 'user') {
  await page.goto(route);
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption('context_compression_before');
  await expect(page.locator('[data-hook-event-panel="context_compression_before"]')).toBeVisible();
  const add = page.getByRole('button', { name: 'Add another action to this event', exact: true });
  if (await add.isVisible()) await add.click();
  const form = page.getByRole('region', { name: 'Hook and Action editor', exact: true }).last();
  await form.getByRole('combobox', { name: 'Action kind', exact: true }).selectOption('compression');
  await form.getByRole('textbox', { name: /compression system prompt$/ }).fill('Preserve requests, decisions and verified tool evidence.');
  await form.getByRole('textbox', { name: /compression task prompt$/ }).fill('Draft QA summary');
  const created = await save<{ actions: Array<{ id: string }> }>(page, 'hookConfigurationRouter.createHook', () =>
    form
      .locator('..')
      .getByRole('button', { name: `Save ${owner} Hook`, exact: true })
      .click(),
  );
  await page.reload();
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption('context_compression_before');
  await page
    .getByRole('textbox', { name: `${created.actions[0].id} compression task prompt`, exact: true })
    .fill('Edited QA summary: keep failures, paths and pending checks.');
  const saved = page
    .getByRole('region', { name: 'Hook and Action editor', exact: true })
    .filter({ has: page.getByRole('textbox', { name: `${created.actions[0].id} compression task prompt`, exact: true }) });
  await save(page, 'hookConfigurationRouter.updateHook', () =>
    saved
      .locator('..')
      .getByRole('button', { name: `Save ${owner} Hook`, exact: true })
      .click(),
  );
  await page.reload();
  await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption('context_compression_before');
  await expect(page.getByRole('textbox', { name: `${created.actions[0].id} compression task prompt`, exact: true })).toHaveValue(
    'Edited QA summary: keep failures, paths and pending checks.',
  );
}

test('UI creates, edits and executes the QA agency with subagency, parallel agents and scoped Hooks', async ({ page, agencyApi }, testInfo) => {
  // Authoring ten persisted hooks with reloads shares the host with packaged QA builds.
  test.setTimeout(300_000);
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-workshop-ui-')));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspace });
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'lilka-qa-workspace', scripts: { test: 'bun test', typecheck: 'tsc --noEmit' } }));
  try {
    const support = await agencyApi.seed({ agencyName: 'Provider prerequisites', agents: ['QA Planner', 'QA Workspace', 'QA Scripts'], steps: [] });
    const project = await prerequisite<{ id: string }>('projectRouter.createProject', { name: 'Workshop UI QA', localFolderPath: workspace });
    for (const agentId of Object.values(support.agentIds)) await prerequisite('projectRouter.linkAgent', { projectId: project.id, agentId });
    const agents = Object.values(support.agentIds);
    const child = await createAgency(page, project.id, 'QA subagency');
    const inspect = await addStep(page, 'Inspect workspace', agents);
    await connect(page, 'Inspect workspace', 'Completed');
    const childFinal = (await steps(child)).find((step) => step.name === 'Completed')!;
    const main = await createAgency(page, project.id, 'QA full workflow');
    const prepare = await addStep(page, 'Prepare', agents);
    const delegate = await addStep(page, 'Delegate', agents, 'subagency', child);
    const parallel = await addStep(page, 'Parallel checks', agents.slice(1), 'parallel');
    const consolidate = await addStep(page, 'Consolidate', agents);
    for (const [from, to] of [
      ['Prepare', 'Delegate'],
      ['Delegate', 'Parallel checks'],
      ['Parallel checks', 'Consolidate'],
      ['Consolidate', 'Completed'],
    ])
      await connect(page, from, to);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Remove connection from Delegate to Parallel checks', exact: true })).toBeVisible();
    const graph = await steps(main);
    const branches = graph.filter((step) => step.parentId === parallel);
    expect(branches.map((step) => step.name).sort()).toEqual(['Check scripts', 'Check workspace']);
    expect(graph.find((step) => step.id === delegate)?.subAgencyId).toBe(child);
    expect(graph.find((step) => step.id === prepare)?.description).toContain('Edited instructions');
    const final = graph.find((step) => step.name === 'Completed')!;

    const skill = await createAuditSkill(page, project.id);
    const projectHooks = `/projects/${project.id}/harness/settings/hooks`;
    for (const event of scriptEvents) await scriptHook(page, projectHooks, 'project', event, skill, [event, 'project']);
    await compressionHook(page, projectHooks, 'project');
    await scriptHook(page, `/projects/${project.id}/harness/workshop/agents/${agents[0]}/hooks`, 'agent', 'user_message_after', skill, [
      'user_message_after',
      'agent',
    ]);
    await compressionHook(page, '/settings/hooks', 'user');
    await page.goto(projectHooks);
    for (const event of ['run_cancel', 'subagent_start', 'subagent_stop', 'turn_interrupt']) {
      await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption(event);
      await expect(page.locator(`[data-hook-event-panel="${event}"]`)).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Action kind', exact: true }).getByRole('option')).toHaveCount(0);
      await expect(page.getByRole('alert')).toContainText('does not change the run');
    }
    const saved = await query<Array<{ event: string; actions: Array<{ kind: string; config: unknown }> }>>('hookConfigurationRouter.listHooks', {
      owner: { type: 'project', id: project.id },
    });
    expect(saved.map((hook) => hook.event)).toEqual(expect.arrayContaining([...scriptEvents, 'context_compression_before']));

    // Exercise the real scoped lifecycle and script process; only model tokens are controlled.
    await agencyApi.registerFixture('QA Planner', textResponse('QA chat completed'));
    await page.goto(`/projects/${project.id}/work?agent=${agents[0]}`);
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption(agents[0]);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Validate the QA Hooks');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('QA chat completed');
    await expect.poll(() => readFileSync(join(workspace, 'hook-audit.jsonl'), 'utf8')).toContain('session_end');
    const audit = readFileSync(join(workspace, 'hook-audit.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    for (const event of ['session_start', 'session_end', 'user_message_before', 'user_message_after', 'agent_message_before', 'agent_message_after'])
      expect(audit.some((item) => item.event === event && item.scope === 'project')).toBe(true);
    expect(audit.some((item) => item.event === 'user_message_after' && item.scope === 'agent')).toBe(true);
    expect(audit.every((item) => item.cwd === workspace && item.package === 'lilka-qa-workspace')).toBe(true);

    await agencyApi.registerStepFixture(prepare, sendTaskResponse('QA checklist', delegate));
    await agencyApi.registerStepFixture(inspect, sendTaskResponse('Subagency evidence PASS', childFinal.id, 'concluído'));
    for (const branch of branches)
      await agencyApi.registerStepFixture(branch.id, [{ type: 'mock-delay', ms: 500 } as never, ...textResponse(`${branch.name} PASS`)]);
    await agencyApi.registerStepFixture(consolidate, sendTaskResponse('QA final report PASS', final.id, 'concluído'));
    await page.goto(`/projects/${project.id}/work?view=agencies&agency=${main}`);
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    const taskForm = page.getByRole('dialog', { name: 'Create task', exact: true });
    await taskForm.getByPlaceholder('Describe the task for the agency…').fill('QA UI execution');
    await save(page, 'taskRouter.createTask', () => taskForm.getByRole('button', { name: 'Run', exact: true }).click());
    const history = page.getByRole('button', { name: /^Open history for task QA UI execution.*completed$/ });
    try {
      await expect(history).toBeVisible({ timeout: 45_000 });
    } catch (error) {
      const failedTasks = await agencyApi.queryTasksByAgency(main);
      const persisted = await Promise.all(failedTasks.map(async (task) => (await fetch(`${server()}/__e2e/persisted-task/${task.id}`)).json()));
      const diagnostics = { api: failedTasks, persisted, requests: await agencyApi.generationRequests() };
      writeFileSync(testInfo.outputPath('unexpected-task-state.json'), JSON.stringify(diagnostics, null, 2));
      await testInfo.attach('unexpected-task-state', { path: testInfo.outputPath('unexpected-task-state.json'), contentType: 'application/json' });
      throw error;
    }
    const tasks = await agencyApi.queryTasksByAgency(main);
    expect(tasks).toHaveLength(1);
    const response = await fetch(`${server()}/__e2e/persisted-task/${tasks[0].id}`);
    expect(response.ok).toBe(true);
    const persisted = await response.json();
    expect(persisted.status).toBe('completed');
    const executions = JSON.parse(persisted.stepExecutions);
    for (const stepId of [prepare, delegate, inspect, parallel, ...branches.map((step) => step.id), consolidate, final.id])
      expect(executions.find((step: { stepId: string }) => step.stepId === stepId)?.status).toBe('completed');
    const workers = executions.filter((step: { stepId: string }) => branches.some((branch) => branch.id === step.stepId));
    expect(Math.max(...workers.map((step: { startedAt: string }) => Date.parse(step.startedAt)))).toBeLessThan(
      Math.min(...workers.map((step: { completedAt: string }) => Date.parse(step.completedAt))),
    );
    expect(executions.find((step: { stepId: string }) => step.stepId === consolidate)?.input).toContain('Check scripts PASS');
    expect(executions.find((step: { stepId: string }) => step.stepId === consolidate)?.input).toContain('Check workspace PASS');
    await page.reload();
    await history.click();
    await expect(page.getByRole('dialog')).toContainText('QA final report PASS');
    await page.screenshot({ path: testInfo.outputPath('completed-history.png') });
    await testInfo.attach('hook-audit', { body: JSON.stringify(audit, null, 2), contentType: 'application/json' });
    await testInfo.attach('persisted-execution', { body: JSON.stringify(persisted, null, 2), contentType: 'application/json' });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('UI edits a failing script Hook and the next chat executes the repaired action', async ({ page, agencyApi }, testInfo) => {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-hook-repair-ui-')));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspace });
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'hook-repair-qa' }));
  try {
    const support = await agencyApi.seed({ agencyName: 'Hook repair prerequisites', agents: ['QA Hook Repair'], steps: [] });
    const agent = support.agentIds['QA Hook Repair'];
    const project = await prerequisite<{ id: string }>('projectRouter.createProject', { name: 'Hook repair UI QA', localFolderPath: workspace });
    await prerequisite('projectRouter.linkAgent', { projectId: project.id, agentId: agent });
    const skill = await createAuditSkill(page, project.id);
    const route = `/projects/${project.id}/harness/settings/hooks`;
    await scriptHook(page, route, 'project', 'session_start', skill, ['fail', 'project']);
    await agencyApi.registerFixture('QA Hook Repair', textResponse('QA recovered after editing Hook'));
    await page.goto(`/projects/${project.id}/work?agent=${agent}`);
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption(agent);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Fail the QA Hook once');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect
      .poll(async () => JSON.stringify(await query('hookConfigurationRouter.inspectHookExecutions', { projectId: project.id })))
      .toContain('HOOK_PROCESS_NON_ZERO_EXIT');
    await expect(page.getByText('QA recovered after editing Hook', { exact: true })).toHaveCount(0);
    await page.goto(route);
    await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption('session_start');
    await page.getByRole('textbox', { name: / args$/ }).fill('["session_start","repaired-project"]');
    await save(page, 'hookConfigurationRouter.updateHook', () => page.getByRole('button', { name: 'Save project Hook', exact: true }).click());
    await page.reload();
    await page.getByRole('combobox', { name: 'When the Hook runs', exact: true }).selectOption('session_start');
    await expect(page.getByRole('textbox', { name: / args$/ })).toHaveValue('["session_start","repaired-project"]');
    await page.goto(`/projects/${project.id}/work?agent=${agent}`);
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption(agent);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Execute the repaired QA Hook');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('QA recovered after editing Hook');
    const audit = readFileSync(join(workspace, 'hook-audit.jsonl'), 'utf8');
    expect(audit).toContain('repaired-project');
    await page.reload();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('QA recovered after editing Hook');
    await testInfo.attach('repaired-hook-audit', { body: audit, contentType: 'application/jsonl' });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('parallel project steps complete with persisted session Hooks', async ({ page, agencyApi }, testInfo) => {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-parallel-hooks-')));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspace });
  writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'lilka-qa-workspace' }));
  try {
    const inner = await agencyApi.seed({ agencyName: 'Hook child', agents: ['Child'], steps: [{ name: 'Inspect', order: 0, agentName: 'Child' }] });
    const seed = await agencyApi.seed({
      agencyName: 'Parallel hooks regression',
      agents: ['A', 'B'],
      steps: [
        { name: 'Prepare', order: 0, agentName: 'A' },
        { name: 'Delegate', order: 1, subAgencyId: inner.agencyId },
        {
          name: 'Gather',
          order: 2,
          parallelChildren: [
            { name: 'One', order: 0, agentName: 'A' },
            { name: 'Two', order: 1, agentName: 'B' },
          ],
        },
        { name: 'Close', order: 3, agentName: 'A' },
      ],
    });
    const project = await prerequisite<{ id: string }>('projectRouter.createProject', { name: 'Parallel hooks project', localFolderPath: workspace });
    for (const agentId of [...Object.values(seed.agentIds), ...Object.values(inner.agentIds)])
      await prerequisite('projectRouter.linkAgent', { projectId: project.id, agentId });
    await prerequisite('projectRouter.linkAgency', { projectId: project.id, agencyId: seed.agencyId });
    const skill = await createAuditSkill(page, project.id);
    await scriptHook(page, `/projects/${project.id}/harness/settings/hooks`, 'project', 'session_start', skill, ['session_start', 'project']);
    const [template] = await query<Array<{ actions: Array<{ config: Record<string, unknown>; failurePolicy: unknown }> }>>(
      'hookConfigurationRouter.listHooks',
      { owner: { type: 'project', id: project.id } },
    );
    for (const event of scriptEvents.filter((event) => event !== 'session_start')) {
      await prerequisite('hookConfigurationRouter.createHook', {
        draft: {
          owner: { type: 'project', id: project.id },
          event,
          resolution: 'compose',
          enabled: true,
          order: 0,
          condition: null,
          actions: [{ config: { ...template.actions[0].config, args: [event, 'project'] }, failurePolicy: template.actions[0].failurePolicy }],
        },
      });
    }
    await compressionHook(page, `/projects/${project.id}/harness/settings/hooks`, 'project');
    await compressionHook(page, '/settings/hooks', 'user');
    await agencyApi.registerStepFixture(inner.stepIds.Inspect, sendTaskResponse('Child PASS', inner.stepIds.Finalizado, 'concluído'));
    await agencyApi.registerStepFixture(seed.stepIds.Prepare, sendTaskResponse('Prepared', seed.stepIds.Delegate));
    await agencyApi.registerStepFixture(seed.stepIds.One, textResponse('One PASS'));
    await agencyApi.registerStepFixture(seed.stepIds.Two, textResponse('Two PASS'));
    await agencyApi.registerStepFixture(seed.stepIds.Close, sendTaskResponse('Final PASS', seed.stepIds.Finalizado, 'concluído'));
    await agencyApi.registerFixture('A', textResponse('Chat before parallel PASS'));
    await page.goto(`/projects/${project.id}/work?agent=${seed.agentIds.A}`);
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption(seed.agentIds.A);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Chat before agency');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Assistant response' }).last()).toContainText('Chat before parallel PASS');
    const task = await prerequisite<{ id: string }>('taskRouter.createTask', {
      type: 'agency',
      agencyId: seed.agencyId,
      projectId: project.id,
      input: 'Parallel hook QA',
      autoStart: false,
    });
    await prerequisite('taskRouter.startTask', { id: task.id });
    const result = await agencyApi.waitForTask(task.id, 15000);
    writeFileSync(testInfo.outputPath('parallel-hooks-result.json'), JSON.stringify(result, null, 2));
    expect(result.status, JSON.stringify(result)).toBe('completed');
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
