import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../../agency/helpers/fixture-builders';
import { expect, test } from '../code-fixture';
import { expandExplorerFolder, openExplorerFile } from '../helpers/code-ui';
import { textResponse } from '../helpers/fixture-builders';

test('edits project code and persists it to the workspace', async ({ page, projectDir }) => {
  await expandExplorerFolder(page, 'src');
  await openExplorerFile(page, 'main.ts');
  await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible();
  await page.locator('.monaco-editor:visible .view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('export const ciSmoke = 42;\n');
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => readFileSync(join(projectDir, 'src/main.ts'), 'utf8')).toBe('export const ciSmoke = 42;\n');
});

test('sends a message, renders its response and attaches a file in Work', async ({ page, mockApi }) => {
  const { agentId } = await mockApi.seedAgent('CI smoke agent');
  await mockApi.registerFixture('CI smoke agent', textResponse('Deterministic CI response'));
  const target = new URL(page.url());
  target.searchParams.set('agent', agentId);
  await page.goto(target.toString());
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await expect(message).toBeEnabled();
  await message.fill('Deterministic CI message');
  await message.press('Enter');
  const messages = page.getByRole('region', { name: 'Conversation messages' });
  await expect(messages.getByText('Deterministic CI response', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(messages.getByText('Deterministic CI message', { exact: true })).toBeVisible();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'ci-note.txt', mimeType: 'text/plain', buffer: Buffer.from('deterministic attachment') });
  await expect(page.getByText('ci-note.txt', { exact: true }).first()).toBeVisible();
});

test('runs an agency from Work and shows the completed task', async ({ page, mockApi }) => {
  const seed = await mockApi.seedAgency({
    agencyName: 'CI workflow',
    agents: ['CI planner', 'CI finisher'],
    steps: [
      { name: 'Plan', agentName: 'CI planner', order: 0 },
      { name: 'Finish', agentName: 'CI finisher', order: 1 },
    ],
  });
  await mockApi.registerStepFixture(seed.stepIds.Plan, sendTaskResponse('CI plan ready', seed.stepIds.Finish));
  await mockApi.registerStepFixture(seed.stepIds.Finish, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'CI agency completed'));
  await page.reload();
  await page.getByRole('button', { name: /^Agencies(?: \d+)?$/ }).click();
  await page.getByRole('listbox', { name: 'Linked agencies' }).getByText('CI workflow', { exact: true }).click();
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Create task' });
  await form.locator('textarea').fill('CI agency input');
  await form.getByRole('button', { name: 'Run task', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.getByText('CI agency input', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByText('CI agency input', { exact: true }).first().click();
  await expect(page.getByText('CI agency completed', { exact: false }).first()).toBeVisible({ timeout: 30_000 });
});
