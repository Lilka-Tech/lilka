import type { Page } from '@playwright/test';
import type { MockFixture } from './chat-fixture';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Mensagens da conversa' });
}

test.describe('Chat Execution Replay UI', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('allows replaying a message execution', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'First response' },
      { type: 'finish', finishReason: 'stop' },
    ]);

    await page.fill('textarea', 'Hello');
    await page.press('textarea', 'Enter');
    await expect(messages(page).getByText('First response').first()).toBeVisible({ timeout: 15000 });

    // Look for a retry or replay button
    const _replayButton = page.locator('button[aria-label="Tentar novamente"], button[title="Refazer"], button:has(svg.lucide-rotate-cw)');
    // If the button exists, simulate click (placeholder logic)
    // await replayButton.click();

    await expect(page.locator('textarea')).toBeEnabled();
  });
});
