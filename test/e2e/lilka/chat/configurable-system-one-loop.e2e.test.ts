import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { expect, openAgentDraft, test } from './chat-fixture';

const baseUrl = () => readFileSync(resolve(__dirname, '.server-url'), 'utf8').trim();
async function fixture() {
  const projects = (await (await fetch(`${baseUrl()}/trpc/projectRouter.queryProjects`)).json()) as { result: { data: Array<{ id: string }> } };
  const agents = (await (await fetch(`${baseUrl()}/trpc/agentRouter.queryAgents`)).json()) as { result: { data: Array<{ id: string; name: string }> } };
  const agent = agents.result.data.find((item) => item.name === 'Jev E2E Agent');
  if (!agent) throw new Error('Jev E2E Agent fixture missing');
  return { projectId: projects.result.data[0]!.id, agentId: agent.id };
}
async function reset() {
  const { agentId } = await fixture();
  const response = await fetch(`${baseUrl()}/trpc/agentRouter.updateAgent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: agentId,
      decisionGraph: createSystemOneGraphPreset(),
    }),
  });
  expect(response.ok).toBe(true);
}

test.describe('configurable System 1 diagram', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async () => {
    await reset();
  });
  test.afterEach(async () => {
    await reset();
  });

  test('opens the persisted preset as one diagram at desktop width', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    const diagram = page.getByRole('region', { name: 'Decision flow diagram' });
    await expect(diagram).toBeVisible();
    await expect(diagram.getByRole('button', { name: 'choice next_action' })).toBeVisible();
    await expect(diagram.getByRole('button', { name: 'Route choose_tool' })).toBeVisible();
    await expect(page.getByText('Saved revision: 0')).toBeVisible();
  });

  test('edits a question and saves the graph across reload', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    await page.getByRole('button', { name: 'choice next_action' }).click();
    await page.getByRole('textbox', { name: 'Question prompt' }).fill('Choose a different action?');
    await page.getByRole('button', { name: 'Save decision flow' }).click();
    await expect(page.getByText('Saved revision: 1')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'choice next_action' }).click();
    await expect(page.getByRole('textbox', { name: 'Question prompt' })).toHaveValue('Choose a different action?');
  });

  test('connects a result to a step directly on the diagram and persists the route', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    await page.getByRole('button', { name: 'Connect next_action blocked' }).click();
    await page.getByRole('button', { name: 'terminal return_default' }).click();
    await page.getByRole('button', { name: 'Save decision flow' }).click();
    await page.reload();
    const routes = page.getByRole('button', { name: /^Route / });
    await expect(routes).toHaveCount(8);
  });

  test('offers keyboard accessible connection controls at narrow width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    await expect(page.getByRole('group', { name: 'Decision diagram' })).toBeVisible();
    await page.getByText('Conectar etapas por formulário').click();
    await page.getByRole('combobox', { name: 'Connection source' }).selectOption('next_action');
    await page.getByRole('combobox', { name: 'Connection result' }).selectOption('blocked');
    await page.getByRole('combobox', { name: 'Connection target' }).selectOption('return_default');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Route / })).toHaveCount(8);
  });

  test('selects a route on the canvas and changes priority and enabled state', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    await page.getByRole('button', { name: 'Route choose_tool' }).click();
    await page.getByRole('spinbutton', { name: 'Priority choose_tool' }).fill('5');
    await page.getByRole('checkbox', { name: 'Enabled choose_tool' }).uncheck();
    await page.getByRole('button', { name: 'Save decision flow' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Route choose_tool' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Priority choose_tool' })).toHaveValue('5');
    await expect(page.getByRole('checkbox', { name: 'Enabled choose_tool' })).not.toBeChecked();
  });

  test('previews the System 1 preset when creating an Agent and opens its editor', async ({ page }) => {
    const { projectId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents`);
    await page
      .getByRole('button', { name: /Create Agent/i })
      .first()
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Name' }).fill(`Graph browser ${Date.now()}`);
    await dialog.getByRole('combobox', { name: 'Initial backend (optional)' }).selectOption('model');
    const model = dialog.getByRole('combobox', { name: /Select a model/i });
    await model.selectOption({
      label: await model.locator('option').filter({ hasText: /jev/i }).first().innerText(),
    });
    await expect(dialog.getByRole('region', { name: 'System 1 preset preview' })).toBeVisible();
    await dialog.getByRole('button', { name: /Create Agent/i }).click();
    await expect(page.getByRole('region', { name: 'Decision flow diagram' })).toBeVisible();
    await expect(page).toHaveURL(/\/runtime$/);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Decision flow diagram' })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Máximo de etapas por execução' })).toHaveValue('12');
  });

  test('shows the persisted answer, route, terminal effect and revision of an actual run', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    const choice = await fetch(`${baseUrl()}/__e2e/choice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ choices: ['blocked'] }),
    });
    expect(choice.ok).toBe(true);
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Run the configured graph');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    await expect(
      page.getByRole('region', { name: 'Conversation messages' }).getByText('Não foi possível atender ao pedido com as Tools disponíveis.'),
    ).toBeVisible();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/executions`);
    await page
      .locator('summary')
      .filter({ hasText: /Decision graph v1 · revision 0 · Engine/ })
      .first()
      .click();
    const path = page.getByRole('list', { name: 'Executed decision path' }).first();
    await expect(path).toContainText('next_action · choice');
    await expect(path).toContainText('choose_blocked');
    await expect(path).toContainText('blocked · terminal');
    await expect(page.getByText(/Decision graph v1 · revision 0 · Engine/).first()).toBeVisible();
  });
});
