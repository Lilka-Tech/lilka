import { expect, test } from '@playwright/test';

test.describe('Prompts UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/prompts');
  });

  test('displays prompts page', async ({ page }) => {
    // Wait for main content to be loaded
    await page.waitForTimeout(1000);
    // Simple check that it did not throw an error and is on the page
    await expect(page.locator('body')).toBeVisible();
  });
});
