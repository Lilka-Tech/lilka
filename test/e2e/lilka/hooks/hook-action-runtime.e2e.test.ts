import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const serverUrl = () => readFileSync(resolve('test/e2e/lilka/hooks/.server-url'), 'utf8').trim();

async function query<T>(procedure: string, input?: unknown): Promise<T> {
  const suffix = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const response = await fetch(`${serverUrl()}/trpc/${procedure}${suffix}`);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}

async function mutate<T>(procedure: string, input: unknown): Promise<T> {
  const response = await fetch(`${serverUrl()}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return (JSON.parse(body) as { result: { data: T } }).result.data;
}

test('saved Hook Action executes around a Jev Engine chat and keeps its trace after reload', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-hook-jev-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
  const project = await mutate<{ id: string }>('projectRouter.createProject', { name: `Hook Jev isolation ${Date.now()}`, localFolderPath: folder });
  const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find((item) => item.name === 'jev-latest');
  if (!model) throw new Error('Jev E2E model was not seeded');
  const agentName = `Jev Hook isolation ${Date.now()}`;
  const agent = await mutate<{ id: string }>('agentRouter.createAgent', {
    name: agentName,
    description: 'Isolated Hook and Jev Engine acceptance Agent',
    systemPrompt: 'Return a blocked answer for unavailable capabilities.',
    modelId: model.id,
  });
  await mutate('projectRouter.linkAgent', { projectId: project.id, agentId: agent.id });
  try {
    await page.goto(`/projects/${project.id}/harness/workshop/agents/${agent.id}/hooks`);
    const editor = page.locator('[data-hook-scope="agent"]');
    await expect(editor).toBeVisible({ timeout: 20_000 });
    await editor.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
    await editor.getByLabel('Hook resolution').selectOption('compose');
    await editor.getByLabel('New Action kind').selectOption('command');
    await editor.getByRole('button', { name: 'Add Action' }).click();
    await editor.locator('[data-action-kind="command"] textarea[aria-label$=" input"]').fill('["/bin/echo","jev-hook"]');
    await editor.getByRole('button', { name: 'Save agent Hook' }).click();
    await expect(editor.getByLabel('Saved Hook owner')).toContainText(`agent:${agent.id}`);

    const choice = await fetch(`${serverUrl()}/__e2e/choice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ choices: ['blocked'] }),
    });
    expect(choice.ok).toBe(true);
    await page.goto(`/projects/${project.id}/chat?agent=${agent.id}`);
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: agentName });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Use the local Engine');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    await expect(
      page.getByRole('region', { name: 'Conversation messages' }).getByText('Não foi possível atender ao pedido com as Tools disponíveis.').first(),
    ).toBeVisible({ timeout: 20_000 });

    await page.goto(`/projects/${project.id}/harness/workshop/agents/${agent.id}/hooks`);
    const inspection = page.getByRole('region', { name: 'Hook execution inspection' }).first();
    await expect(inspection).toContainText('command', { timeout: 15_000 });
    await expect(inspection).toContainText('completed');
    await expect(inspection).not.toContainText('/bin/echo');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Hook execution inspection' }).first()).toContainText('completed');
  } finally {
    await mutate('projectRouter.deleteProject', { id: project.id });
    rmSync(folder, { recursive: true, force: true });
  }
});

test('Agent without a runtime selects one System 1 model and opens its decision flow', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-runtime-choice-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
  const project = await mutate<{ id: string }>('projectRouter.createProject', { name: `Runtime choice ${Date.now()}`, localFolderPath: folder });
  try {
    const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find((item) => item.name === 'jev-latest');
    if (!model) throw new Error('Jev E2E model was not seeded');
    const agent = await mutate<{ id: string }>('agentRouter.createAgent', { name: `Unconfigured Agent ${Date.now()}`, scopeProjectId: project.id });
    await page.goto(`/projects/${project.id}/harness/workshop/agents/${agent.id}/runtime`);
    const selector = page.getByRole('combobox', { name: 'Modelo de execução' });
    await expect(selector).toHaveValue('');
    await expect(page.getByLabel('Decision flow diagram')).toHaveCount(0);
    await selector.selectOption(model.id);
    await expect(page.getByLabel('Decision flow diagram')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Como a engine decide e repete o loop' })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Máximo de etapas por execução' })).toHaveValue('12');
    await expect(page.getByText('Inspeção técnica da execução')).toBeVisible();
    await expect(page.getByText('Operações efetivas (somente leitura)')).toBeHidden();
    const diagram = page.getByLabel('Decision diagram');
    await expect(diagram).toHaveCSS('display', 'grid');
    await expect(diagram.locator('.lk-decision-graph-node').first()).toBeVisible();
    await expect(diagram.locator('svg')).toHaveCount(0);
    await expect(selector).toBeEnabled({ timeout: 15_000 });
    const agents = await query<Array<{ id: string; executionSequence: Array<{ type: string; id: string }> }>>('agentRouter.queryAgentsByProject', {
      projectId: project.id,
    });
    expect(agents.find((item) => item.id === agent.id)?.executionSequence.map(({ type, id }) => ({ type, id }))).toEqual([{ type: 'model', id: model.id }]);
  } finally {
    await mutate('projectRouter.deleteProject', { id: project.id });
    rmSync(folder, { recursive: true, force: true });
  }
});

test('real LM Studio Engine completes a chat with a persisted Hook Action', async ({ page }) => {
  test.skip(process.env.LILKA_HOOK_REAL_PROVIDER !== '1', 'Opt in with local LM Studio qwen/qwen3-4b');
  test.setTimeout(120_000);
  const project = (await query<Array<{ id: string }>>('projectRouter.queryProjects'))[0];
  if (!project) throw new Error('No Project in isolated Hook E2E server');
  const agent = (await query<Array<{ id: string; name: string }>>('agentRouter.queryAgentsByProject', { projectId: project.id })).find(
    (item) => item.name === 'Assistente Geral',
  );
  if (!agent) throw new Error('Default Agent was not seeded');

  await page.goto(`/projects/${project.id}/harness/settings/hooks`);
  const editor = page.locator('[data-hook-scope="project"]');
  await expect(editor).toBeVisible({ timeout: 20_000 });
  await editor.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await editor.getByLabel('New Action kind').selectOption('command');
  await editor.getByRole('button', { name: 'Add Action' }).click();
  await editor.locator('[data-action-kind="command"] textarea[aria-label$=" input"]').fill('["/bin/echo","real-provider-hook"]');
  await editor.getByRole('button', { name: 'Save project Hook' }).click();
  await expect(editor.getByLabel('Saved Hook owner')).toContainText(`project:${project.id}`);

  await page.goto(`/projects/${project.id}/chat?agent=${agent.id}`);
  await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Assistente Geral' });
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Reply with exactly READY.');
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
  await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('READY').first()).toBeVisible({ timeout: 90_000 });

  await page.goto(`/projects/${project.id}/harness/settings/hooks`);
  const inspection = page.getByRole('region', { name: 'Hook execution inspection' }).first();
  await expect(inspection).toContainText('command', { timeout: 15_000 });
  await expect(inspection).toContainText('completed');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Hook execution inspection' }).first()).toContainText('completed');
});
