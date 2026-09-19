import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from './chat-fixture';

// This suite covers the real browser, tRPC and SQLite configuration boundary.
// MockAiAdapter isolates rendering; runtime/Jev effects are asserted by the HTTP integration suite.
type Agent = {
  id: string;
  name: string;
  executionStrategy: string | null;
  decisionModelId: string | null;
  decisionMode: string;
  decisionPolicy: unknown;
};
const serverUrl = () => readFileSync(resolve('test/e2e/lilka/chat/.server-url'), 'utf8').trim();
async function query<T>(name: string): Promise<T> {
  const response = await fetch(`${serverUrl()}/trpc/${name}`);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}
async function currentAgent(): Promise<Agent> {
  const agents = await query<Agent[]>('agentRouter.queryAgents');
  const agent = agents.find((candidate) => candidate.name === 'Assistente Geral');
  if (!agent) throw new Error('Missing isolated default agent');
  return agent;
}
async function openSettings(page: Page): Promise<void> {
  const agent = await currentAgent();
  const [project] = await query<Array<{ id: string }>>('projectRouter.queryProjects');
  await page.goto(`/projects/${project.id}/harness/workshop/agents/${agent.id}/identity`);
  await page.getByText('Fast decision model (System 1)', { exact: true }).click();
  await page.getByLabel('Execution strategy', { exact: true }).scrollIntoViewIfNeeded();
}
async function chooseFake(page: Page): Promise<string> {
  const models = await query<Array<{ id: string; backendKind: string }>>('agentRouter.queryDecisionModels');
  const fake = models.find((model) => model.backendKind === 'fake');
  if (!fake) throw new Error('Missing seeded local decision model');
  await page.getByLabel('Fast decision model', { exact: true }).selectOption(fake.id);
  await expect(page.getByRole('button', { name: 'Shadow', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Authority', exact: true }).click();
  return fake.id;
}

test.describe('Execution strategies in the project UI', () => {
  test.beforeEach(async () => {
    const agent = await currentAgent();
    const response = await fetch(`${serverUrl()}/trpc/agentRouter.updateAgent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: agent.id,
        executionStrategy: null,
        decisionModelId: null,
        decisionMode: 'none',
        decisionPolicy: null,
      }),
    });
    expect(response.ok).toBe(true);
  });

  for (const strategy of ['system_2_only', 'system_1_first', 'system_2_first', 'system_1_only']) {
    test(`${strategy}: saves the same agent and survives reload`, async ({ page }) => {
      await openSettings(page);
      const original = await currentAgent();
      const backendId = await chooseFake(page);
      await expect(page.getByLabel('Execution strategy', { exact: true })).toHaveValue('system_2_first');
      await page.getByLabel('Execution strategy', { exact: true }).selectOption(strategy);
      await expect.poll(currentAgent).toMatchObject({
        id: original.id,
        executionStrategy: strategy,
        decisionModelId: backendId,
        decisionMode: 'authority',
      });
      await page.reload();
      await page.getByText('Fast decision model (System 1)', { exact: true }).click();
      await expect(page.getByLabel('Execution strategy', { exact: true })).toHaveValue(strategy);
      await expect(page.getByLabel('Fast decision model', { exact: true })).toHaveValue(backendId);
      await expect(page.getByRole('button', { name: 'Authority', exact: true })).toHaveAttribute('aria-pressed', 'true');
      if (strategy === 'system_1_only') {
        await expect(page.getByText(/System 1 Only never calls System 2/)).toBeVisible();
        await expect(page.getByText(/Open generation, ACP and Copilot are unsupported; execution stops explicitly/)).toBeVisible();
      }
    });
  }

  test('legacy default and missing backend remain explicit, and clearing the backend resets mode', async ({ page }) => {
    await openSettings(page);
    await expect(page.getByLabel('Execution strategy', { exact: true })).toHaveValue('system_2_only');
    await page.getByLabel('Execution strategy', { exact: true }).selectOption('system_1_first');
    await expect(page.getByText(/System 1 First requires a decision model in authority mode/)).toBeVisible();
    await expect(page.getByText(/ACP and Copilot use System 2 First/)).toBeVisible();
    await chooseFake(page);
    await page.getByLabel('Fast decision model', { exact: true }).selectOption('none');
    await expect.poll(currentAgent).toMatchObject({
      executionStrategy: 'system_1_first',
      decisionModelId: null,
      decisionMode: 'none',
    });
    await expect(page.getByRole('button', { name: 'Authority', exact: true })).toHaveCount(0);
  });

  test('System 1 Only stays selected when the backend is cleared and explains its closed execution requirement', async ({ page }) => {
    await openSettings(page);
    await chooseFake(page);
    await page.getByLabel('Execution strategy', { exact: true }).selectOption('system_1_only');
    await page.getByLabel('Fast decision model', { exact: true }).selectOption('none');
    await expect.poll(currentAgent).toMatchObject({ executionStrategy: 'system_1_only', decisionModelId: null, decisionMode: 'none' });
    await page.reload();
    await page.getByText('Fast decision model (System 1)', { exact: true }).click();
    await expect(page.getByLabel('Execution strategy', { exact: true })).toHaveValue('system_1_only');
    await expect(page.getByText(/System 1 Only never calls System 2/)).toBeVisible();
    await expect(page.getByText(/Requires a decision model in authority mode/)).toBeVisible();
    await expect(page.getByText(/Without a backend, execution uses System 2 Only/)).toHaveCount(0);
  });

  test('invalid decision JSON is explained and preserves the saved policy', async ({ page }) => {
    await openSettings(page);
    await chooseFake(page);
    await page.getByText('Advanced: policy JSON', { exact: true }).click();
    const policy = page.getByLabel('Decision policy JSON', { exact: true });
    await policy.fill('{"thresholds":{"default":0.91}}');
    await expect.poll(async () => (await currentAgent()).decisionPolicy).toEqual({ thresholds: { default: 0.91 } });
    await policy.fill('{broken');
    await expect(page.getByText('Invalid JSON — not saved.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await currentAgent()).decisionPolicy).toEqual({ thresholds: { default: 0.91 } });
    await page.screenshot({
      path: resolve('output/playwright/invalid-decision-policy.png'),
    });
  });

  test('desktop and narrow settings keep strategy controls within the viewport', async ({ page }) => {
    mkdirSync(resolve('output/playwright'), { recursive: true });
    await openSettings(page);
    await chooseFake(page);
    await page.getByLabel('Execution strategy', { exact: true }).selectOption('system_1_only');
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const select = page.getByLabel('Execution strategy', { exact: true });
      await select.scrollIntoViewIfNeeded();
      const box = await select.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.width).toBeGreaterThanOrEqual(140);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const agentRow = page.getByRole('option', { name: /^Assistente Geral/ });
      const rowBox = await agentRow.boundingBox();
      expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(width);
      const listBox = await page.getByRole('listbox', { name: 'Agent list', exact: true }).boundingBox();
      expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(listBox!.y + listBox!.height);
      await page.screenshot({
        path: resolve(`output/playwright/execution-strategy-${width}.png`),
      });
    }
  });

  test('configured strategy allows chat streaming and persisted replay without external tokens', async ({ page, mockApi }) => {
    await openSettings(page);
    await chooseFake(page);
    await page.getByLabel('Execution strategy', { exact: true }).selectOption('system_1_first');
    await expect.poll(async () => (await currentAgent()).executionStrategy).toBe('system_1_first');
    await mockApi.registerFixture('Assistente Geral', [
      { type: 'text-delta', text: 'Offline strategy response saved.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await openAgentDraft(page);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Validate the configured agent');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const messages = page.getByRole('region', {
      name: 'Conversation messages',
    });
    await expect(messages.getByText('Offline strategy response saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('Offline strategy response saved.', { exact: true })).toBeVisible();
    await page.screenshot({
      path: resolve('output/playwright/execution-strategy-chat.png'),
    });
  });
});
