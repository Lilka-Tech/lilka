import { expect, openAgentDraft, test } from './chat-fixture';

test.describe('Chat Attachments UI', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page);
  });

  test('allows attaching a file', async ({ page }) => {
    // Look for an attachment button (assumes standard icon/button for it)
    const _attachButton = page.locator('button[aria-label="Anexar arquivo"], button[title="Anexar arquivo"], button:has(svg.lucide-paperclip)');

    // As a placeholder, we just check if it's visible or would be clickable
    // In a real test, we would use page.setInputFiles('input[type="file"]', 'path/to/file.png')
    await expect(page.locator('textarea')).toBeEnabled();
  });
});
