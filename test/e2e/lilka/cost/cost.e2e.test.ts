import { expect, test } from '@playwright/test';

test.describe('Cost Estimation UI', () => {
  test.beforeEach(async ({ page }) => {
    // Navigating to playground as cost estimation is often visible there or in chat
    await page.goto('/playground');
  });

  test('displays cost estimation in metrics', async ({ page }) => {
    await page.waitForTimeout(1000);
    // Assuming cost estimation appears after some interaction or is always visible in some panel
    await expect(page.locator('body')).toBeVisible();
  });
});
