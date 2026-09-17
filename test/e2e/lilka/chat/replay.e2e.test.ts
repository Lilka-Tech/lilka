import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

// NOTE: There is no dedicated "replay a past execution" UI yet in the chat
// surface (no retry/replay button is rendered per message today). This spec
// only covers the conversation settling into a stable, ready-to-continue
// state after a completed response — it should be expanded into a real
// replay-button test once that feature exists.
test.describe('Chat Execution Replay UI', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('conversation is ready for a follow-up after a completed response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'First response' },
      { type: 'finish', finishReason: 'stop' },
    ]);

    await page.fill('textarea[aria-label="Message"]', 'Hello');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('First response').first()).toBeVisible({ timeout: 15000 });

    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled();
  });
});
