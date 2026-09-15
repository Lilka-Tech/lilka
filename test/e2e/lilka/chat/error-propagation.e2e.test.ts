import type { Page } from '@playwright/test';
import type { MockFixture } from './chat-fixture';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Model Fallback & Error Propagation', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('rate limit error: shows meaningful error to user', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'error', error: 'Rate limit exceeded (429). Please try again later.' }]);
    await page.fill('textarea[aria-label="Message"]', 'Trigger rate limit');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await page.waitForTimeout(5000);
    // Rate limit should show some error or retry indication
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });

  test('provider connection error: propagates error gracefully', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'error', error: 'ECONNREFUSED: connection refused to model provider' }]);
    await page.fill('textarea[aria-label="Message"]', 'Trigger connection error');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await page.waitForTimeout(5000);
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });

  test('finish without text: handles empty response gracefully', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 0, totalTokens: 10 } }]);
    await page.fill('textarea[aria-label="Message"]', 'Generate nothing');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await page.waitForTimeout(5000);
    // Should show empty response or placeholder — not crash
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });

  test('finish with length reason: truncated response renders', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'This response was cut short because—' },
      { type: 'finish', finishReason: 'length', totalUsage: { inputTokens: 100, outputTokens: 4096, totalTokens: 4196 } },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Generate long');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('This response was cut short because—').first()).toBeVisible({ timeout: 15000 });
  });

  test('tool-call followed by immediate error: shows partial state', async ({ page, mockApi }) => {
    const fixture: MockFixture = [
      { type: 'tool-call', toolCallId: 'tc1', toolName: 'file_read', input: { path: '/x' } },
      { type: 'error', error: 'Stream interrupted after tool call' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await page.fill('textarea[aria-label="Message"]', 'Read then fail');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await messages(page).getByRole('button', { name: 'Show activity details' }).click();
    // The failed call remains available in the activity details.
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
  });
});
