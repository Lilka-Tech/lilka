import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openAgentDraft, test } from './chat-fixture';

const server = () => readFileSync(resolve(__dirname, '.server-url'), 'utf8').trim();
async function query(method: string) {
  const response = await fetch(`${server()}/trpc/${method}`);
  expect(response.ok).toBe(true);
  return (await response.json()).result.data;
}

test('System 2 frontend configuration persists, discovers, chooses, generates, executes and reloads its trace', async ({ page }) => {
  const projects = await query('projectRouter.queryProjects');
  const agents = await query('agentRouter.queryAgents');
  const agent = agents.find((item: { name: string }) => item.name === 'Action Surface S2 E2E Agent');
  expect(agent).toBeTruthy();
  await page.goto(`/projects/${projects[0].id}/harness/workshop/agents/${agent.id}/runtime`);
  const configuration = page.getByRole('region', { name: 'Action Surface' });
  await expect(configuration).toBeVisible({ timeout: 20000 });
  await expect(configuration).toContainText('System 2 selects actions using choice');
  await configuration.getByLabel('Maximum actions per surface').fill('12');
  await configuration.getByRole('button', { name: 'Save Action Surface' }).click();
  await expect
    .poll(async () => (await query('agentRouter.queryAgents')).find((item: { id: string }) => item.id === agent.id)?.actionSurface?.maxActions)
    .toBe(12);
  await page.reload();
  await expect(configuration.getByLabel('Maximum actions per surface')).toHaveValue('12');
  const fixture = await fetch(`${server()}/__e2e/surface-system-two`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      outputs: [{ choice: 'tools:search' }, { choice: 'tools:execute:fixture_echo' }, { content: 'S2 verified content' }, { choice: 'finish' }],
    }),
  });
  expect(fixture.ok).toBe(true);
  await openAgentDraft(page, 'Action Surface S2 E2E Agent');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Echo S2 verified content');
  await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  await expect(messages.getByText('Action Surface S2 verified content', { exact: true })).toBeVisible({ timeout: 20000 });
  const evidence = await (await fetch(`${server()}/__e2e/surface-system-two`)).json();
  expect(evidence.effects).toEqual(['S2 verified content']);
  expect(evidence.remaining).toEqual([]);
  expect(evidence.requests).toHaveLength(5);
  expect(JSON.stringify(evidence.requests[0])).not.toContain('tools:execute:fixture_echo');
  expect(JSON.stringify(evidence.requests[1])).toContain('tools:execute:fixture_echo');
  expect(JSON.stringify(evidence.requests[2])).toContain('selectedAction');
  await page.reload();
  await expect(messages.getByText('Action Surface S2 verified content', { exact: true })).toBeVisible({ timeout: 20000 });
  const activity = messages.getByRole('button', { name: 'Show activity details', exact: true });
  if (await activity.count()) await activity.first().click();
  await expect(messages.getByText(/Action Surface · generate/).first()).toBeVisible();
});

test('System 1 persists an optional generator and delegates generated fields after choice', async ({ page }) => {
  const projects = await query('projectRouter.queryProjects');
  const agents = await query('agentRouter.queryAgents');
  const agent = agents.find((item: { name: string }) => item.name === 'Action Surface S1 Delegated E2E Agent');
  const models = await query('modelRouter.queryModels');
  const generator = models.find((item: { name: string }) => item.name === 'action-surface-s2-fixture');
  await page.goto(`/projects/${projects[0].id}/harness/workshop/agents/${agent.id}/runtime`);
  const delegation = page.getByRole('region', { name: 'Generation delegation' });
  await expect(delegation).toBeVisible({ timeout: 20000 });
  await expect(delegation).toContainText('choice actions only');
  await delegation.getByRole('combobox', { name: 'Default generation model' }).selectOption(generator.id);
  await expect
    .poll(async () => (await query('agentRouter.queryAgents')).find((item: { id: string }) => item.id === agent.id)?.generationModelId)
    .toBe(generator.id);
  await page.reload();
  await expect(delegation.getByRole('combobox', { name: 'Default generation model' })).toHaveValue(generator.id);
  await expect(page.getByRole('region', { name: 'Action Surface' })).toContainText('delegated to the configured System 2');
  expect(
    (
      await fetch(`${server()}/__e2e/choice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ choices: ['tools:search', 'generate:tool:fixture_echo', 'result:first'] }),
      })
    ).ok,
  ).toBe(true);
  expect(
    (
      await fetch(`${server()}/__e2e/surface-system-two`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outputs: [{ content: 'delegated verified content' }] }),
      })
    ).ok,
  ).toBe(true);
  await openAgentDraft(page, 'Action Surface S1 Delegated E2E Agent');
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await message.fill('Echo delegated verified content');
  await message.press('Enter');
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  await expect(messages.getByText('delegated verified content', { exact: false }).last()).toBeVisible({ timeout: 20000 });
  await expect.poll(async () => (await (await fetch(`${server()}/__e2e/surface-system-two`)).json()).effects).toEqual(['delegated verified content']);
  const evidence = await (await fetch(`${server()}/__e2e/surface-system-two`)).json();
  expect(evidence.remaining).toEqual([]);
  expect(evidence.requests).toHaveLength(1);
  expect(evidence.requests[0].tools ?? []).toHaveLength(0);
  await page.reload();
  await expect(messages.getByText('delegated verified content', { exact: false }).last()).toBeVisible();
  const activity = messages.getByRole('button', { name: 'Show activity details', exact: true });
  if (await activity.count()) await activity.first().click();
  const generated = messages.locator('details[aria-label="Action Surface generate"]').first();
  await expect(generated).toBeVisible();
  await generated.locator('summary').click();
  await expect(generated.locator('pre')).toContainText(generator.id);
  await expect(generated.locator('pre')).toContainText('delegated');
});
