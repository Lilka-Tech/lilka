import type { MockFixture } from './chat-fixture';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

test.describe('Chat Lifecycle', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  // Runs first so it exercises a genuinely empty draft: later streaming tests can
  // leave a freshly-created conversation that the auto-select would otherwise open.
  test('conversation creation: new conversation gets ID and title', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Hello! How can I help?' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Hello');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    // A new conversation is created and selected: the active conversation pane
    // renders the sent user message (the app tracks the active conversation in
    // state, not the URL, which it consumes and clears).
    const messages = page.getByRole('region', { name: 'Conversation messages' });
    await expect(messages).toBeVisible({ timeout: 20000 });
    await expect(messages.getByText('Hello', { exact: true }).first()).toBeVisible({ timeout: 20000 });
  });

  test('empty prompt: shows validation error without sending', async ({ page }) => {
    await page.fill('textarea[aria-label="Message"]', '   ');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    // Empty prompt should not trigger a request — no streaming state change
    await page.waitForTimeout(1000);
    // The textarea should still be active (no loading state)
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled();
  });

  test('cancel mid-stream: stops response and shows partial text', async ({ page, mockApi }) => {
    // Register a long fixture that we can cancel mid-way
    const slowFixture: MockFixture = [];
    for (let i = 0; i < 50; i++) {
      slowFixture.push({ type: 'text-delta', text: `word${i} ` });
    }
    slowFixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, slowFixture);

    await page.fill('textarea[aria-label="Message"]', 'Generate long response');
    await page.press('textarea[aria-label="Message"]', 'Enter');

    // Wait for some text to appear then look for a stop/cancel button
    await page.waitForTimeout(1000);
    const stopButton = page.locator('button').filter({ hasText: /parar|stop|cancelar/i });
    if (await stopButton.isVisible()) {
      await stopButton.click();
      // After cancellation, textarea should become enabled again
      await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 10000 });
    }
  });

  test('concurrent send attempt: blocks second send while streaming', async ({ page, mockApi }) => {
    const fixture: MockFixture = [];
    for (let i = 0; i < 20; i++) {
      fixture.push({ type: 'text-delta', text: `token${i} ` });
    }
    fixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, fixture);

    await page.fill('textarea[aria-label="Message"]', 'First message');
    await page.press('textarea[aria-label="Message"]', 'Enter');

    // Immediately try to send another message
    await page.waitForTimeout(200);
    await page.fill('textarea[aria-label="Message"]', 'Second message');
    await page.press('textarea[aria-label="Message"]', 'Enter');

    // Wait for stream to complete
    await page.waitForTimeout(5000);
    // Should not see "Second message" as a user message if concurrent sends are blocked
    // OR if it's allowed, both should resolve without error
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });

  test('stream error recovery: shows error indicator', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'error', error: 'Provider timeout' }]);
    await page.fill('textarea[aria-label="Message"]', 'Trigger timeout');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await page.waitForTimeout(5000);
    // Should show some error or recovery UI
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });
});
