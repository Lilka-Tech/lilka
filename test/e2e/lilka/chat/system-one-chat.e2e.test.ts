import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openAgentDraft, test } from './chat-fixture';

const baseUrl = () => readFileSync(resolve(__dirname, '.server-url'), 'utf8').trim();
const packageJson = JSON.parse(readFileSync(resolve(__dirname, '../../../../package.json'), 'utf8')) as { name: string; dependencies: Record<string, string> };
const nestVersion = `@nestjs/core ${packageJson.dependencies['@nestjs/core']}`;

async function choose(...choices: string[]) {
  const response = await fetch(`${baseUrl()}/__e2e/choice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ choices }),
  });
  expect(response.ok).toBe(true);
}

async function trace(): Promise<{ requests: Array<{ state: any; questions: any }>; toolEffects: number; remaining: string[] }> {
  const response = await fetch(`${baseUrl()}/__e2e/choice`);
  expect(response.ok).toBe(true);
  return response.json();
}

test.describe('System One normal chat', () => {
  test('configures Action Surface in the frontend, discovers a tool, executes and reloads its result', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    const query = async (method: string) => {
      const response = await fetch(`${baseUrl()}/trpc/${method}`);
      expect(response.ok).toBe(true);
      return (await response.json()).result.data;
    };
    const projects = await query('projectRouter.queryProjects');
    const agents = await query('agentRouter.queryAgents');
    const agent = agents.find((item: { name: string }) => item.name === 'Jev E2E Agent');
    await page.goto(`/projects/${projects[0].id}/harness/workshop/agents/${agent.id}/runtime`);
    const configuration = page.getByRole('region', { name: 'Action Surface' });
    await expect(configuration).toBeVisible({ timeout: 20000 });
    await configuration.getByLabel('Maximum actions per surface').fill('8');
    await configuration.getByRole('checkbox', { name: 'Filesystem (navigation, read, search)' }).uncheck();
    await configuration.getByRole('checkbox', { name: 'MCP (capability search)' }).uncheck();
    await configuration.getByRole('checkbox', { name: 'Skills (skill search)' }).uncheck();
    await configuration.getByRole('button', { name: 'Save Action Surface' }).click();
    await expect
      .poll(async () => (await query('agentRouter.queryAgents')).find((item: { id: string }) => item.id === agent.id)?.actionSurface?.maxActions)
      .toBe(8);
    await page.reload();
    await expect(configuration.getByLabel('Maximum actions per surface')).toHaveValue('8');
    await choose('tools:search', 'tools:execute:package_version', 'result:last');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Qual versão do NestJS está sendo usada?');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const messages = page.getByRole('region', { name: 'Conversation messages' });
    await expect(messages.getByText(nestVersion).first()).toBeVisible({ timeout: 20000 });
    const result = await trace();
    expect(result.toolEffects).toBe(1);
    expect(result.requests).toHaveLength(3);
    expect(Object.keys(result.requests[0].questions.next_action.criteria)).toContain('tools:search');
    expect(Object.keys(result.requests[0].questions.next_action.criteria)).not.toContain('tools:execute:package_version');
    expect(Object.keys(result.requests[1].questions.next_action.criteria)).toContain('tools:execute:package_version');
    await page.reload();
    await expect(messages.getByText(nestVersion).first()).toBeVisible({ timeout: 20000 });
  });

  test('can select the exact configured default before any Tool effect', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    await choose('default:a33fd196-2d2f-4d73-81c0-4c1fdb905743');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Preciso de ajuda');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const messages = page.getByRole('region', { name: 'Conversation messages' });
    await expect(messages.getByText('Preciso de mais detalhes.').first()).toBeVisible({ timeout: 20_000 });
    const result = await trace();
    expect(result.requests).toHaveLength(1);
    expect(result.toolEffects).toBe(0);
    await page.reload();
    await expect(messages.getByText('Preciso de mais detalhes.').first()).toBeVisible({ timeout: 20_000 });
  });

  test('rejects a Tool ID outside the authorized candidate set without executing it', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    await choose('tool:ungranted');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Run an ungranted Tool');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    await expect.poll(async () => (await trace()).requests.length).toBe(1);
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled({ timeout: 20_000 });
    const result = await trace();
    expect(result.toolEffects).toBe(0);
    expect(Object.keys(result.requests[0].questions.next_action.criteria)).not.toContain('tool:ungranted');
  });

  test('returns an explicit blocked answer with no Tool effect', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    await choose('blocked');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Do something outside your capabilities');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const messages = page.getByRole('region', { name: 'Conversation messages' });
    await expect(messages.getByText('Não foi possível atender ao pedido com as Tools disponíveis.').first()).toBeVisible({ timeout: 20_000 });
    const result = await trace();
    expect(result.requests).toHaveLength(1);
    expect(result.toolEffects).toBe(0);
  });

  test('cancels a pending choice without executing a Tool', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    await choose('wait:abort');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Inspect the package slowly');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    await expect.poll(async () => (await trace()).requests.length).toBe(1);
    await page.getByRole('button', { name: 'Stop generation' }).click();
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled({ timeout: 20_000 });
    expect((await trace()).toolEffects).toBe(0);
  });
});

test('ACP Engine still completes, persists and reloads a normal chat response', async ({ page, mockApi }) => {
  await mockApi.clearFixtures();
  await openAgentDraft(page, 'ACP E2E Agent');
  await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'ACP E2E Agent · ACP' });
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Answer through ACP');
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  await expect(messages.getByText('ACP E2E response').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled({ timeout: 30_000 });
  await page.reload();
  await expect(messages.getByText('ACP E2E response').first()).toBeVisible({ timeout: 20_000 });
});

test('generative Model still streams and persists through normal chat without a choice request', async ({ page, mockApi }) => {
  await mockApi.clearFixtures();
  await mockApi.registerFixture('Assistente Geral', [
    { type: 'text-delta', text: 'Generative ' },
    { type: 'text-delta', text: 'E2E response' },
    { type: 'finish', finishReason: 'stop' },
  ]);
  await openAgentDraft(page);
  await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Assistente Geral' });
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Answer through the generative Model');
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  await expect(messages.getByText('Generative E2E response').first()).toBeVisible({ timeout: 20_000 });
  expect((await trace()).requests).toHaveLength(0);
  await page.reload();
  await expect(messages.getByText('Generative E2E response').first()).toBeVisible({ timeout: 20_000 });
});

test('Agent Runtime tab shows the complete choice plan from the live inspector', async ({ page }) => {
  const projectsResponse = await fetch(`${baseUrl()}/trpc/projectRouter.queryProjects`);
  const projects = (await projectsResponse.json()) as { result: { data: Array<{ id: string }> } };
  const projectId = projects.result.data[0].id;
  const agentsResponse = await fetch(`${baseUrl()}/trpc/agentRouter.queryAgentsByProject?input=${encodeURIComponent(JSON.stringify({ projectId }))}`);
  const agents = (await agentsResponse.json()) as { result: { data: Array<{ id: string; name: string }> } };
  const agent = agents.result.data.find((item) => item.name === 'Inspector E2E Agent');
  if (!agent) throw new Error('Inspector E2E Agent was not seeded');
  const inspected = await fetch(
    `${baseUrl()}/trpc/agentRouter.queryAgentEffectiveRuntime?input=${encodeURIComponent(JSON.stringify({ agentId: agent.id, projectId }))}`,
  );
  expect(inspected.ok).toBe(true);
  await page.goto(`/projects/${projectId}/harness/workshop/agents/${agent.id}/runtime`);
  const surface = page.getByRole('region', { name: 'Action Surface' });
  await expect(surface).toBeVisible({ timeout: 20_000 });
  await expect(surface).toContainText('Discovery is required');
  await expect(surface).toContainText('System 1 executes fully materialized choice actions');
  await expect(surface.getByLabel('Maximum actions per surface')).toHaveValue('24');
  const runtime = (await inspected.json()).result.data;
  expect(runtime.actionSurface.discovery).toBe('required');
  expect(runtime.actionSurface.decision).toBe('choice');
  expect(runtime.actionSurface.generation).toBe('unavailable');
  await expect(page.getByText('jev-latest', { exact: false }).first()).toBeVisible();
});
