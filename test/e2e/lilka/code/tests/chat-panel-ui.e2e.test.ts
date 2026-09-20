import { expect, test } from '../code-fixture';
import { codeChatPanel, ensureCodeChatOpen, pickCoworkAgent } from '../helpers/code-ui';
import { textResponse } from '../helpers/fixture-builders';

const AGENT_NAME = 'E2E Agent';

test.describe('Work composer and side panel', () => {
  test.beforeEach(async ({ page }) => {
    await ensureCodeChatOpen(page);
  });

  test('requires an agent before sending from an empty project', async ({ page }) => {
    await expect(codeChatPanel(page).getByRole('textbox', { name: 'Message', exact: true })).toHaveAttribute('placeholder', 'Choose an agent to get started');
    await expect(codeChatPanel(page).getByRole('textbox', { name: 'Message', exact: true })).toBeDisabled();
    await expect(codeChatPanel(page).getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  });

  test('resizes the current Work side panel with keyboard arrows', async ({ page }) => {
    const separator = page.getByRole('separator', { name: /Resize (files|changes) panel/ });
    const before = Number(await separator.getAttribute('aria-valuenow'));
    await separator.press('ArrowLeft');
    await expect(separator).toHaveAttribute('aria-valuenow', String(before + 16));
    await separator.press('ArrowRight');
    await expect(separator).toHaveAttribute('aria-valuenow', String(before));
  });

  test('keeps side panel resizing within its advertised limits', async ({ page }) => {
    const separator = page.getByRole('separator', { name: /Resize (files|changes) panel/ });
    for (let index = 0; index < 60; index++) await separator.press('ArrowRight');
    await expect(separator).toHaveAttribute('aria-valuenow', (await separator.getAttribute('aria-valuemin'))!);
    for (let index = 0; index < 60; index++) await separator.press('ArrowLeft');
    await expect(separator).toHaveAttribute('aria-valuenow', (await separator.getAttribute('aria-valuemax'))!);
  });

  test('resizes the side panel by pointer', async ({ page }) => {
    const separator = page.getByRole('separator', { name: /Resize (files|changes) panel/ });
    const before = Number(await separator.getAttribute('aria-valuenow'));
    const box = await separator.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 - 60, box!.y + box!.height / 2);
    await page.mouse.up();
    await expect.poll(async () => Number(await separator.getAttribute('aria-valuenow'))).toBeGreaterThan(before);
  });

  test('hides and restores the side panel without losing the composer', async ({ page }) => {
    await page.getByRole('button', { name: 'Hide side panel', exact: true }).click();
    await expect(page.getByRole('separator', { name: /Resize (files|changes) panel/ })).not.toBeVisible();
    await expect(codeChatPanel(page)).toBeVisible();
    await page.getByRole('button', { name: 'Show files and terminals', exact: true }).click();
    await expect(page.getByRole('separator', { name: /Resize (files|changes) panel/ })).toBeVisible();
  });

  test('attaches two real files and removes only the selected attachment', async ({ page }) => {
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles([
        { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
        { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
      ]);
    await expect(codeChatPanel(page).getByText('a.txt', { exact: true })).toBeVisible();
    await expect(codeChatPanel(page).getByText('b.txt', { exact: true })).toBeVisible();
    await codeChatPanel(page)
      .getByRole('button', { name: /Remove.*a.txt/ })
      .click();
    await expect(codeChatPanel(page).getByText('a.txt', { exact: true })).not.toBeVisible();
    await expect(codeChatPanel(page).getByText('b.txt', { exact: true })).toBeVisible();
  });

  test('Enter sends a message through the selected agent', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Response received'));
    await pickCoworkAgent(page, AGENT_NAME);
    await codeChatPanel(page).locator('textarea').fill('Send this');
    await codeChatPanel(page).locator('textarea').press('Enter');
    await expect(codeChatPanel(page).getByText('Response received', { exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test('Shift+Enter adds a newline without sending', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Should not appear'));
    await pickCoworkAgent(page, AGENT_NAME);
    const textarea = codeChatPanel(page).locator('textarea');
    await textarea.fill('Line one');
    await textarea.press('Shift+Enter');
    await textarea.pressSequentially('Line two');
    await expect(textarea).toHaveValue('Line one\nLine two');
    expect(await mockApi.generationLog()).toHaveLength(0);
  });
});
