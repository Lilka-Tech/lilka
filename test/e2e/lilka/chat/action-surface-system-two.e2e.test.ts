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
