import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Background Agents Integration', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('user interaction resets inactivity timer (chat does not freeze)', async ({ page, mockApi }) => {
    // Send a message — this should reset both debounce timers
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Response 1' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Message 1');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Response 1').first()).toBeVisible({ timeout: 15000 });

    // Send another message quickly — timers should be reset, no background agents triggered
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Response 2' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Message 2');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Response 2').first()).toBeVisible({ timeout: 15000 });

    // Chat should remain responsive (background agents did NOT run/block)
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 10_000 });
  });

  test('multiple rapid messages do not trigger background agents prematurely', async ({ page, mockApi }) => {
    // Simulate rapid interaction — each message resets the timer
    for (let i = 0; i < 5; i++) {
      await mockApi.registerFixture(AGENT_NAME, [
        { type: 'text-delta', text: `Reply ${i}` },
        { type: 'finish', finishReason: 'stop' },
      ]);
      await page.waitForSelector('textarea[aria-label="Message"]:not([disabled])', { timeout: 15_000 });
      // Small gap between sends mirrors real typing latency and avoids racing
      // the 150ms settle/invalidate window in useConversationStream.
      await page.waitForTimeout(300);
      await page.fill('textarea[aria-label="Message"]', `Quick message ${i}`);
      await page.press('textarea[aria-label="Message"]', 'Enter');
      await expect(messages(page).getByText(`Reply ${i}`).first()).toBeVisible({ timeout: 15000 });
    }

    // All messages delivered, chat is still responsive
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 10_000 });
  });

  test('chat remains responsive during long conversation', async ({ page, mockApi }) => {
    // Simulate a conversation with tool calls (which would have generated improvement signals)
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'tool-call', toolCallId: 'tc1', toolName: 'file_read', input: { path: '/test' } },
      { type: 'tool-result', toolCallId: 'tc1', toolName: 'file_read', output: 'content' },
      { type: 'text-delta', text: 'I read the file.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Read my file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('I read the file.').first()).toBeVisible({ timeout: 15000 });

    // Send follow-up (resets timer, so improvement agent won't fire yet)
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Done!' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Thanks');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Done!').first()).toBeVisible({ timeout: 15000 });

    // Chat is still snappy
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 10_000 });
  });
});
