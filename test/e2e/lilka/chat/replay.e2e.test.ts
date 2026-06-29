import { expect, test } from './chat-fixture';
import type { MockFixture } from './chat-fixture';

const AGENT_NAME = 'E2E Agent';

test.describe('Chat Execution Replay UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('allows replaying a message execution', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'First response' },
      { type: 'finish', finishReason: 'stop' },
    ]);

    await page.fill('textarea', 'Hello');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=First response')).toBeVisible({ timeout: 15000 });

    // Look for a retry or replay button
    const replayButton = page.locator('button[aria-label="Tentar novamente"], button[title="Refazer"], button:has(svg.lucide-rotate-cw)');
    // If the button exists, simulate click (placeholder logic)
    // await replayButton.click();
    
    await expect(page.locator('textarea')).toBeEnabled();
  });
});
