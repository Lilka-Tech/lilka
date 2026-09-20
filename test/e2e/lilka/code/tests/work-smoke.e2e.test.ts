import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../../agency/helpers/fixture-builders';
import { expect, test } from '../code-fixture';
import { expandExplorerFolder, openExplorerFile, pickCoworkAgent } from '../helpers/code-ui';
import { textResponse } from '../helpers/fixture-builders';

test('edits project code and persists it to the workspace', async ({ page, projectDir }) => {
  await expandExplorerFolder(page, 'src');
  await openExplorerFile(page, 'main.ts');
  await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible();
  await page.locator('.monaco-editor:visible .view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('export const ciSmoke = 42;\n');
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => readFileSync(join(projectDir, 'src/main.ts'), 'utf8')).toBe('export const ciSmoke = 42;\n');
});

test('sends a message, renders its response and attaches a file in Work', async ({ page, mockApi }) => {
  await mockApi.seedAgent('CI smoke agent');
  await mockApi.registerFixture('CI smoke agent', textResponse('Deterministic CI response'));
  await pickCoworkAgent(page, 'CI smoke agent');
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
    .setInputFiles({
      name: 'ci-note.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('deterministic attachment'),
    });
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
  await form.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.getByText('CI agency input', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByText('CI agency input', { exact: true }).first().click();
  await expect(page.getByText('CI agency completed', { exact: false }).first()).toBeVisible({ timeout: 30_000 });
});

test('continues a conversation after explicitly binding its local checkout', async ({ page, mockApi, projectDir }) => {
  const checkoutPath = realpathSync(projectDir);
  await mockApi.seedAgent('Shared conversation agent');
  await mockApi.registerFixture('Shared conversation agent', textResponse('Before local binding'));
  await pickCoworkAgent(page, 'Shared conversation agent');
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await message.fill('Conversation to continue');
  await message.press('Enter');
  await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('Before local binding', { exact: true })).toBeVisible();
  const projectId = new URL(page.url()).pathname.split('/')[2];
  const listed = await page.request.get(`/trpc/conversationRouter.queryConversations?input=${encodeURIComponent(JSON.stringify({ projectId }))}`);
  expect(listed.ok()).toBe(true);
  const conversation = ((await listed.json()) as { result: { data: Array<{ id: string }> } }).result.data[0];
  // Imported conversations intentionally lack this private execution binding.
  // Use the product mutation to reproduce that state without editing SQLite.
  const cleared = await page.request.post('/trpc/conversationRouter.updateConversation', { data: { id: conversation.id, workspaceSelection: null } });
  expect(cleared.ok()).toBe(true);
  await page.reload();
  const picker = page.getByRole('region', { name: 'Conversation workspace' });
  await expect(picker).toBeVisible();
  const history = page.getByRole('region', { name: 'Conversation messages' });
  await expect(history.getByRole('article').first()).toHaveAccessibleName('Message from Local user');
  await expect(history.getByRole('article').last()).toHaveAccessibleName('Assistant response');
  await expect(message).toBeDisabled();
  const use = picker.getByRole('button', { name: 'Use for this conversation', exact: true });
  await expect(use).toBeDisabled();
  await picker.getByRole('combobox', { name: 'Choose a local checkout' }).selectOption(checkoutPath);
  await use.click();
  await expect(picker).not.toBeVisible();
  await expect(message).toBeEnabled();
  const owner = await page.request.get(
    `/trpc/worktreeRouter.getOwnerWorkspace?input=${encodeURIComponent(JSON.stringify({ kind: 'conversation', id: conversation.id }))}`,
  );
  expect(((await owner.json()) as { result: { data: { members: Array<{ worktreePath: string }> } } }).result.data.members[0].worktreePath).toBe(checkoutPath);
  await mockApi.registerFixture('Shared conversation agent', textResponse('Continued after local binding'));
  await message.fill('Continue on this installation');
  await message.press('Enter');
  await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('Continued after local binding', { exact: true })).toBeVisible();
});
