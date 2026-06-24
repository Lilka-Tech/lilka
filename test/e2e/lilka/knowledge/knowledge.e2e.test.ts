import { expect, test } from '@playwright/test';

test.describe('Knowledge Base UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/knowledge');
  });

  test('displays knowledge base page', async ({ page }) => {
    await page.waitForTimeout(1000);
    await expect(page.locator('body')).toBeVisible();
  });
});
