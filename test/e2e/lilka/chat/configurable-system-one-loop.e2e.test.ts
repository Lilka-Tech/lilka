import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openAgentDraft, test } from './chat-fixture';

const baseUrl = () => readFileSync(resolve(__dirname, '.server-url'), 'utf8').trim();
async function query<T>(path: string, input?: unknown): Promise<T> {
  const url = `${baseUrl()}/trpc/${path}${input ? `?input=${encodeURIComponent(JSON.stringify(input))}` : ''}`;
  const response = await fetch(url);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}
async function mutate<T>(path: string, input: unknown): Promise<T> {
  const response = await fetch(`${baseUrl()}/trpc/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return (JSON.parse(body) as { result: { data: T } }).result.data;
}
async function fixture() {
  const projects = await query<Array<{ id: string }>>('projectRouter.queryProjects');
  const agents = await query<Array<{ id: string; name: string }>>('agentRouter.queryAgents');
  const agent = agents.find((item) => item.name === 'Jev E2E Agent');
  if (!agent) throw new Error('Jev E2E Agent fixture missing');
  return { projectId: projects[0]!.id, agentId: agent.id };
}

test.describe('reusable System 1 engine', () => {
  test('edits a Workshop engine and propagates its graph to a linked Agent', async ({ page }) => {
    const { projectId } = await fixture();
    const models = await query<Array<{ id: string; interactionKind?: string }>>('modelRouter.queryModels');
    const model = models.find((item) => item.interactionKind === 'choice');
    if (!model) throw new Error('Typed choice model fixture missing');
    const engine = await mutate<{ id: string }>('decisionEngineRouter.create', { projectId, name: `Decision E2E ${Date.now()}`, description: 'Editable test engine' });
    const agent = await mutate<{ id: string }>('agentRouter.createAgent', { name: `Engine E2E ${Date.now()}`, scopeProjectId: projectId, modelId: model.id, decisionEngineId: engine.id });
    try {
      await page.goto(`/projects/${projectId}/harness/workshop/engines/${engine.id}`);
      await expect(page.getByRole('heading', { name: /Decision E2E/ })).toBeVisible();
      await page.getByRole('spinbutton', { name: 'Máximo de etapas' }).fill('9');
      await page.getByRole('button', { name: 'Salvar engine' }).click();
      await page.reload();
      await expect(page.getByRole('spinbutton', { name: 'Máximo de etapas' })).toHaveValue('9');
      const agents = await query<Array<{ id: string; decisionGraph?: { maxSteps: number } }>>('agentRouter.queryAgentsByProject', { projectId });
      expect(agents.find((item) => item.id === agent.id)?.decisionGraph?.maxSteps).toBe(9);
      await page.goto(`/projects/${projectId}/harness/workshop/agents/${agent.id}/runtime`);
      await expect(page.getByRole('combobox', { name: 'Engine System 1' })).toHaveValue(engine.id);
    } finally {
      await mutate('agentRouter.deleteAgent', { id: agent.id });
      await mutate('decisionEngineRouter.remove', { id: engine.id, projectId });
    }
  });

  test('keeps model and ACP choices visible in Agent execution', async ({ page }) => {
    const { projectId, agentId } = await fixture();
    await page.goto(`/projects/${projectId}/harness/workshop/agents/${agentId}/runtime`);
    await expect(page.getByRole('combobox', { name: 'Modelo de execução' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Tipo de execução' })).toBeVisible();
    const acp = page.getByRole('combobox', { name: 'Tipo de execução' }).locator('option[value="acp"]');
    if (await acp.isEnabled()) {
      await page.getByRole('combobox', { name: 'Tipo de execução' }).selectOption('acp');
      await expect(page.getByRole('combobox', { name: 'Provedor ACP' })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Engine System 1' })).toHaveCount(0);
    } else {
      await expect(acp).toContainText('nenhum provedor configurado');
    }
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
