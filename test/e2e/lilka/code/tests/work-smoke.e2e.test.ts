import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  await expect(messages.getByText('Deterministic CI response', { exact: true })).toBeVisible();
  await expect(messages.getByText('Deterministic CI message', { exact: true })).toBeVisible();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'ci-note.txt', mimeType: 'text/plain', buffer: Buffer.from('deterministic attachment') });
  await expect(page.getByText('ci-note.txt', { exact: true }).first()).toBeVisible();
});
