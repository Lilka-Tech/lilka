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
  test('uses grounded Tools from text, repeats next_action, returns and reloads the NestJS version', async ({ page, mockApi }) => {
    await mockApi.clearFixtures();
    await choose('tool:package_name', 'tool:package_version', 'result:last');
    await openAgentDraft(page, 'Jev E2E Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Jev E2E Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Qual versão do NestJS está sendo usada?');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const messages = page.getByRole('region', { name: 'Conversation messages' });
    await expect.poll(async () => (await trace()).requests.length).toBeGreaterThan(0);
    expect(Object.keys((await trace()).requests[0].questions.next_action.criteria)).toContain('tool:package_name');
    await expect.poll(async () => (await trace()).requests.length).toBe(3);
    const result = await trace();
    expect(result.toolEffects).toBe(2);
    expect(result.requests.map((request) => Object.keys(request.questions)[0])).toEqual(['next_action', 'next_action', 'next_action']);
    expect(result.requests[0].state.instructions.agent).toBe('Use package evidence and return the exact Tool result.');
    expect(result.requests[0].state.userMessages).toContain('Qual versão do NestJS está sendo usada?');
    expect(result.requests[0].state.observations).toEqual([]);
    expect(result.requests[2].state.observations.map((observation: any) => observation.toolName)).toEqual(['package_name', 'package_version']);
    expect(result.requests[2].state.observations.map((observation: any) => observation.error ?? observation.result)).toEqual([packageJson.name, nestVersion]);
    await expect(messages.getByText(nestVersion).first()).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(messages.getByText(nestVersion).first()).toBeVisible({ timeout: 20_000 });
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
