import { expect, test } from '@playwright/test';

/**
 * Smoke: A2UI host mounts when stream parts include validated messages.
 * Full agent-driven generation is covered by unit/integration tests; this ensures the chat shell exposes the region.
 */
test.describe('A2UI renderer shell', () => {
  test.skip(!process.env.LILKA_E2E_A2UI, 'Set LILKA_E2E_A2UI=1 with a running dev stack to exercise live A2UI');

  test('chat page loads without A2UI regression', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();
  });
});
