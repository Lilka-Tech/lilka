import { expect, test } from '../code-fixture';

test.describe('Work Browser panel (visual smoke)', () => {
  test('opens the browser auxiliary view and shows tab chrome', async ({ page }) => {
    const nav = page.getByRole('toolbar', { name: 'Side panel view' });
    await nav.getByRole('button', { name: 'Browser', exact: true }).click();
    await expect(page.getByRole('toolbar', { name: 'Browser tools' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New browser tab', exact: true })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Browser tabs' })).toBeVisible();
  });

  test('adds a second browser tab from the tab bar', async ({ page }) => {
    const nav = page.getByRole('toolbar', { name: 'Side panel view' });
    await nav.getByRole('button', { name: 'Browser', exact: true }).click();
    await page.getByRole('button', { name: 'New browser tab', exact: true }).click();
    const tabs = page.getByRole('toolbar', { name: 'Browser tabs' });
    await expect(tabs.getByRole('button')).toHaveCount(2, { timeout: 10_000 });
  });
});
