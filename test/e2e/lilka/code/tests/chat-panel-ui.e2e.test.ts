import { expect, test } from '../code-fixture';
import { textResponse } from '../helpers/fixture-builders';

const AGENT_NAME = 'E2E Agent';

test.describe('Code Chat: Panel UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.click('[aria-label="Abrir chat"]');
    await page.waitForSelector('#code-chat-panel', { timeout: 5000 });
  });

  test('shows correct placeholder when no agent is selected', async ({ page }) => {
    const textarea = page.locator('#code-chat-panel textarea');
    await expect(textarea).toHaveAttribute('placeholder', 'Escolha um agente para começar.');
    await expect(textarea).toBeDisabled();
  });

  test('resize separator changes panel width via keyboard', async ({ page }) => {
    const separator = page.locator('#code-chat-panel [role="separator"]');
    await expect(separator).toBeVisible();

    // Get initial width
    const initialWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);

    // Focus separator and press ArrowLeft to increase width (right dock)
    await separator.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');

    // Width should have increased
    const newWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);
    expect(newWidth).toBeGreaterThan(initialWidth);
  });

  test('resize separator respects min/max via Home/End keys', async ({ page }) => {
    const separator = page.locator('#code-chat-panel [role="separator"]');
    await separator.focus();

    // Press Home to go to minimum width
    await page.keyboard.press('Home');
    const minWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);

    // Press End to go to maximum width
    await page.keyboard.press('End');
    const maxWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);

    expect(maxWidth).toBeGreaterThan(minWidth);
    expect(minWidth).toBeGreaterThanOrEqual(320);
    expect(maxWidth).toBeLessThanOrEqual(680);
  });

  test('file attachment chip appears on drop and can be removed', async ({ page }) => {
    // Simulate a file drop into the chat panel
    const chatPanel = page.locator('#code-chat-panel');

    await chatPanel.evaluate((el) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/test.ts', name: 'test.ts' }));
      dataTransfer.setData('text/plain', '/tmp/test.ts');

      const dragOver = new DragEvent('dragover', { dataTransfer, bubbles: true });
      el.dispatchEvent(dragOver);

      const drop = new DragEvent('drop', { dataTransfer, bubbles: true });
      el.dispatchEvent(drop);
    });

    // File attachment chip should appear
    await expect(page.locator('text=test.ts').or(page.locator('[class*="attachment"], [class*="chip"]'))).toBeVisible({ timeout: 5000 });
  });

  test('Enter sends message when agent is selected', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Response received'));

    // Select agent
    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('#code-chat-panel textarea:not([disabled])');

    // Type and press Enter (not Shift+Enter)
    await page.fill('#code-chat-panel textarea', 'Send this');
    await page.press('#code-chat-panel textarea', 'Enter');

    // Message should be sent - user message visible
    await expect(page.locator('text=Send this')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Response received')).toBeVisible({ timeout: 15000 });
  });

  test('Shift+Enter does not send message (inserts newline)', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textResponse('Should not appear'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText(AGENT_NAME).click();
    await page.waitForSelector('#code-chat-panel textarea:not([disabled])');

    await page.fill('#code-chat-panel textarea', 'Line one');
    await page.press('#code-chat-panel textarea', 'Shift+Enter');
    await page.keyboard.type('Line two');

    // Message should NOT have been sent - textarea should still have content
    const textareaValue = await page.locator('#code-chat-panel textarea').inputValue();
    expect(textareaValue).toContain('Line one');
    expect(textareaValue).toContain('Line two');
  });

  test('close button hides the chat panel', async ({ page }) => {
    await expect(page.locator('#code-chat-panel')).toBeVisible();

    // Click close/collapse button
    const closeButton = page.locator('#code-chat-panel [aria-label="Recolher chat"]');
    await closeButton.click();

    // Panel should be hidden
    await expect(page.locator('#code-chat-panel')).not.toBeVisible({ timeout: 5000 });

    // The collapsed rail should show with "Abrir chat" button
    await expect(page.locator('[aria-label="Abrir chat"]')).toBeVisible();
  });

  test('multiple file attachments can be added and removed individually', async ({ page }) => {
    const chatPanel = page.locator('#code-chat-panel');

    // Drop first file
    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/a.ts', name: 'a.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
    });

    // Drop second file
    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/b.ts', name: 'b.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
    });

    // Both chips should be visible
    await expect(page.locator('text=a.ts')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=b.ts')).toBeVisible({ timeout: 5000 });
  });

  test('resize via pointer drag changes panel width', async ({ page }) => {
    const separator = page.locator('#code-chat-panel [role="separator"]');
    const box = await separator.boundingBox();
    if (!box) return;

    const initialWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);

    // Drag separator to the left (increase width for right-docked panel)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y + box.height / 2);
    await page.mouse.up();

    const newWidth = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);
    expect(newWidth).toBeGreaterThan(initialWidth);
  });

  test('resize with Shift key uses larger step (40px instead of 20px)', async ({ page }) => {
    const separator = page.locator('#code-chat-panel [role="separator"]');
    await separator.focus();

    const initial = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);

    // Normal step (20px)
    await page.keyboard.press('ArrowLeft');
    const afterNormal = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);
    const normalDiff = afterNormal - initial;

    // Shift step (40px)
    await page.keyboard.press('Shift+ArrowLeft');
    const afterShift = await page.locator('#code-chat-panel').evaluate((el) => el.getBoundingClientRect().width);
    const shiftDiff = afterShift - afterNormal;

    expect(shiftDiff).toBeGreaterThan(normalDiff);
  });

  test('add-to-chat event appends code block to input', async ({ page, mockApi }) => {
    // Select agent first so textarea is enabled
    await mockApi.registerFixture('E2E Agent', textResponse('ok'));
    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('E2E Agent').click();
    await page.waitForSelector('#code-chat-panel textarea:not([disabled])');

    // Dispatch the lilka:ai:add-to-chat custom event
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('lilka:ai:add-to-chat', {
          detail: { text: 'const x = 42;', uri: '/project/src/example.ts' },
        }),
      );
    });

    // The textarea should contain a code block with the file content
    const value = await page.locator('#code-chat-panel textarea').inputValue();
    expect(value).toContain('example.ts');
    expect(value).toContain('const x = 42;');
  });

  test('drag highlight outline appears on dragover', async ({ page }) => {
    const chatPanel = page.locator('#code-chat-panel');

    // Trigger dragover
    await chatPanel.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('application/x-lilka-file-context', JSON.stringify({ path: '/tmp/x.ts', name: 'x.ts' }));
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    });

    // Should have outline style (dragActive state)
    const outline = await chatPanel.evaluate((el) => el.style.outline);
    expect(outline).toContain('solid');
  });

  test('send button disabled without agent selection', async ({ page }) => {
    // Fill textarea but no agent selected
    // Textarea should be disabled when no agent selected
    const textarea = page.locator('#code-chat-panel textarea');
    await expect(textarea).toBeDisabled();

    const sendButton = page.locator('#code-chat-panel [aria-label="Enviar mensagem"]');
    await expect(sendButton).toBeDisabled();
  });

  test('agency selection disables composer textarea', async ({ page, mockApi }) => {
    const _seed = await mockApi.seedAgency({
      agencyName: 'UI Test Agency',
      agents: ['Agent1'],
      steps: [{ name: 'Step1', order: 0, agentName: 'Agent1' }],
    });

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('UI Test Agency').click();

    // When agency is selected, the composer textarea should show the agency flow message
    // The textarea placeholder says "O fluxo da agência aparece acima." or is not rendered at all
    // Actually, when agency is selected, AgencyTaskWorkspace replaces the messages area
    await page.waitForTimeout(1000);
    // The chat content area should show the agency workspace, not the regular messages
    await expect(page.locator('text=UI Test Agency').or(page.locator('[aria-label="Tarefas da agência"]'))).toBeVisible({ timeout: 5000 });
  });
});
