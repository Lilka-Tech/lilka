import { expect, test } from '@playwright/test';

test.describe('Playground UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/playground');
  });

  test('displays playground page', async ({ page }) => {
    await page.waitForTimeout(1000);
    await expect(page.locator('body')).toBeVisible();
  });
});
