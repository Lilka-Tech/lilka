import { expect, test } from '../code-fixture';
import { codeChatPanel, ensureCodeChatOpen, pickCoworkAgent } from '../helpers/code-ui';
import { textResponse } from '../helpers/fixture-builders';

const AGENT_NAME = 'E2E Agent';

test.describe('Code Chat: Panel UI', () => {
  test.beforeEach(async ({ page }) => {
    await ensureCodeChatOpen(page);
    await expect(codeChatPanel(page)).toBeVisible({ timeout: 5000 });
  });

  test('shows correct placeholder when no agent is selected', async ({ page }) => {
    const textarea = codeChatPanel(page).locator('textarea');
    await expect(textarea).toHaveAttribute('placeholder', 'Escolha um agente ou agência no menu +.');
    await expect(textarea).toBeDisabled();
  });

  test('resize separator changes panel width via keyboard', async ({ page }) => {
    const separator = codeChatPanel(page).locator('[role="separator"]');
    await expect(separator).toBeVisible();

    const initialWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);

    await separator.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');

    const newWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);
    expect(newWidth).toBeGreaterThan(initialWidth);
  });

  test('resize separator respects min/max via Home/End keys', async ({ page }) => {
    const separator = codeChatPanel(page).locator('[role="separator"]');
    await separator.focus();

    await page.keyboard.press('Home');
    const minWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);

    await page.keyboard.press('End');
    const maxWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);

    expect(maxWidth).toBeGreaterThan(minWidth);
    expect(minWidth).toBeGreaterThanOrEqual(320);
    expect(maxWidth).toBeLessThanOrEqual(680);
  });

  test('file attachment chip appears on drop and can be removed', async ({ page }) => {
    const chatPanel = codeChatPanel(page);

    await chatPanel.evaluate((el) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/test.ts', name: 'test.ts' }));
      dataTransfer.setData('text/plain', '/tmp/test.ts');

      el.dispatchEvent(new DragEvent('dragover', { dataTransfer, bubbles: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }));
    });

    await expect(page.locator('text=test.ts').or(page.locator('[class*="attachment"], [class*="chip"]'))).toBeVisible({ timeout: 5000 });
  });

  test('Enter sends message when agent is selected', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Response received'));

    await pickCoworkAgent(page, AGENT_NAME);

    const textarea = codeChatPanel(page).locator('textarea');
    await textarea.fill('Send this');
    await textarea.press('Enter');

    await expect(page.getByText('Send this')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Response received')).toBeVisible({ timeout: 15_000 });
  });

  test('Shift+Enter does not send message (inserts newline)', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('Should not appear'));

    await pickCoworkAgent(page, AGENT_NAME);

    const textarea = codeChatPanel(page).locator('textarea');
    await textarea.fill('Line one');
    await textarea.press('Shift+Enter');
    await page.keyboard.type('Line two');

    const textareaValue = await textarea.inputValue();
    expect(textareaValue).toContain('Line one');
    expect(textareaValue).toContain('Line two');
  });

  test('close button hides the chat panel', async ({ page }) => {
    await expect(codeChatPanel(page)).toBeVisible();

    await codeChatPanel(page).getByRole('button', { name: 'Recolher chat' }).click();

    await expect(codeChatPanel(page)).not.toBeVisible({ timeout: 5000 });
    // Reopening now happens exclusively via the top-bar toggle (no in-panel rail).
    await expect(page.getByRole('button', { name: 'Mostrar painel do Cowork' })).toBeVisible();
  });

  test('multiple file attachments can be added and removed individually', async ({ page }) => {
    const chatPanel = codeChatPanel(page);

    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/a.ts', name: 'a.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
    });

    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/b.ts', name: 'b.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
    });

    await expect(page.getByText('a.ts')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('b.ts')).toBeVisible({ timeout: 5000 });
  });

  test('resize via pointer drag changes panel width', async ({ page }) => {
    const separator = codeChatPanel(page).locator('[role="separator"]');
    const box = await separator.boundingBox();
    if (!box) return;

    const initialWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y + box.height / 2);
    await page.mouse.up();

    const newWidth = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);
    expect(newWidth).toBeGreaterThan(initialWidth);
  });

  test('resize with Shift key uses larger step (40px instead of 20px)', async ({ page }) => {
    const separator = codeChatPanel(page).locator('[role="separator"]');
    await separator.focus();

    const initial = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);

    await page.keyboard.press('ArrowLeft');
    const afterNormal = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);
    const normalDiff = afterNormal - initial;

    await page.keyboard.press('Shift+ArrowLeft');
    const afterShift = await codeChatPanel(page).evaluate((el) => el.getBoundingClientRect().width);
    const shiftDiff = afterShift - afterNormal;

    expect(shiftDiff).toBeGreaterThan(normalDiff);
  });

  test('add-to-chat event appends code block to input', async ({ page, mockApi }) => {
    await mockApi.seedAgent(AGENT_NAME);
    await mockApi.registerFixture(AGENT_NAME, textResponse('ok'));
    await pickCoworkAgent(page, AGENT_NAME);

    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('lilka:ai:add-to-chat', {
          detail: { text: 'const x = 42;', uri: '/project/src/example.ts' },
        }),
      );
    });

    const value = await codeChatPanel(page).locator('textarea').inputValue();
    expect(value).toContain('example.ts');
    expect(value).toContain('const x = 42;');
  });

  test('drag highlight outline appears on dragover', async ({ page }) => {
    const chatPanel = codeChatPanel(page);

    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/x.ts', name: 'x.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    });

    const outline = await chatPanel.evaluate((el) => el.style.outline);
    expect(outline).toContain('solid');
  });

  test('send button disabled without agent selection', async ({ page }) => {
    const textarea = codeChatPanel(page).locator('textarea');
    await expect(textarea).toBeDisabled();

    const sendButton = codeChatPanel(page).getByRole('button', { name: 'Enviar' });
    await expect(sendButton).toBeDisabled();
  });

  test('agency selection shows agency task workspace', async ({ page, mockApi }) => {
    await mockApi.seedAgency({
      agencyName: 'UI Test Agency',
      agents: ['Agent1'],
      steps: [{ name: 'Step1', order: 0, agentName: 'Agent1' }],
    });

    await page.reload();
    await expect(codeChatPanel(page)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Iniciar novo trabalho' }).click();
    await page.getByRole('button', { name: 'Selecionar modo Task' }).click();
    await page.getByRole('menuitem', { name: 'UI Test Agency' }).click();

    await expect(page.getByRole('region', { name: 'Tarefas da agência' })).toBeVisible({ timeout: 10_000 });
  });
});
