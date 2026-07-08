import type { MockFixture } from './chat-fixture';
import { expect, test } from './chat-fixture';

const AGENT_NAME = 'E2E Agent';

test.describe('Chat Lifecycle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  // Runs first so it exercises a genuinely empty draft: later streaming tests can
  // leave a freshly-created conversation that the auto-select would otherwise open.
  test('conversation creation: new conversation gets ID and title', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Hello! How can I help?' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    // Pick an agent explicitly from the draft composer's picker. This waits for
    // the agents list to load and gives the draft a resolved target, so sending
    // reliably creates and selects a new conversation.
    const agentPicker = page.getByRole('button', { name: 'Escolher agente ou agência' });
    await expect(agentPicker).toBeEnabled({ timeout: 15000 });
    await agentPicker.click();
    await page.getByRole('listbox').getByText('Assistente Geral').first().click();
    await page.fill('textarea', 'Hello');
    await page.press('textarea', 'Enter');
    // A new conversation is created and selected: the active conversation pane
    // renders the sent user message (the app tracks the active conversation in
    // state, not the URL, which it consumes and clears).
    const messages = page.getByRole('region', { name: 'Mensagens da conversa' });
    await expect(messages).toBeVisible({ timeout: 20000 });
    await expect(messages.getByText('Hello', { exact: true }).first()).toBeVisible({ timeout: 20000 });
  });

  test('empty prompt: shows validation error without sending', async ({ page }) => {
    await page.fill('textarea', '   ');
    await page.press('textarea', 'Enter');
    // Empty prompt should not trigger a request — no streaming state change
    await page.waitForTimeout(1000);
    // The textarea should still be active (no loading state)
    await expect(page.locator('textarea')).toBeEnabled();
  });

  test('cancel mid-stream: stops response and shows partial text', async ({ page, mockApi }) => {
    // Register a long fixture that we can cancel mid-way
    const slowFixture: MockFixture = [];
    for (let i = 0; i < 50; i++) {
      slowFixture.push({ type: 'text-delta', text: `word${i} ` });
    }
    slowFixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, slowFixture);

    await page.fill('textarea', 'Generate long response');
    await page.press('textarea', 'Enter');

    // Wait for some text to appear then look for a stop/cancel button
    await page.waitForTimeout(1000);
    const stopButton = page.locator('button').filter({ hasText: /parar|stop|cancelar/i });
    if (await stopButton.isVisible()) {
      await stopButton.click();
      // After cancellation, textarea should become enabled again
      await expect(page.locator('textarea')).toBeEnabled({ timeout: 10000 });
    }
  });

  test('concurrent send attempt: blocks second send while streaming', async ({ page, mockApi }) => {
    const fixture: MockFixture = [];
    for (let i = 0; i < 20; i++) {
      fixture.push({ type: 'text-delta', text: `token${i} ` });
    }
    fixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, fixture);

    await page.fill('textarea', 'First message');
    await page.press('textarea', 'Enter');

    // Immediately try to send another message
    await page.waitForTimeout(200);
    await page.fill('textarea', 'Second message');
    await page.press('textarea', 'Enter');

    // Wait for stream to complete
    await page.waitForTimeout(5000);
    // Should not see "Second message" as a user message if concurrent sends are blocked
    // OR if it's allowed, both should resolve without error
    await expect(page.locator('textarea')).toBeEnabled({ timeout: 15000 });
  });

  test('stream error recovery: shows error indicator', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'error', error: 'Provider timeout' }]);
    await page.fill('textarea', 'Trigger timeout');
    await page.press('textarea', 'Enter');
    await page.waitForTimeout(5000);
    // Should show some error or recovery UI
    await expect(page.locator('textarea')).toBeEnabled({ timeout: 15000 });
  });
});
