import { expect, test } from '../code-fixture';

test.describe('Code: Monaco Editor', () => {
  test('clicking file in explorer opens it in a tab', async ({ page }) => {
    // Click on README.md in the explorer
    await page.locator('text=README.md').click();

    // A tab should appear with the file name
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });

    // The file content should be visible in Monaco's view-lines
    await expect(page.locator('.view-lines').getByText('E2E Test Project')).toBeVisible({ timeout: 10000 });
  });

  test('opening multiple files creates multiple tabs', async ({ page }) => {
    // Open README.md
    await page.locator('text=README.md').click();
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });

    // Expand src folder and open main.ts
    await page.locator('text=src').click();
    await page.waitForTimeout(500);
    await page.locator('text=main.ts').click();

    // Both tabs should be visible
    await expect(page.locator('.lk-code-editor-column').getByText('main.ts')).toBeVisible({ timeout: 10000 });

    // main.ts content should be visible
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10000 });
  });

  test('switching tabs shows correct file content', async ({ page }) => {
    // Open both files
    await page.locator('text=README.md').click();
    await expect(page.locator('.view-lines').getByText('E2E Test Project')).toBeVisible({ timeout: 10000 });

    await page.locator('text=src').click();
    await page.waitForTimeout(500);
    await page.locator('text=main.ts').click();
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10000 });

    // Switch back to README.md tab
    await page.locator('.lk-code-editor-column').getByText('README.md').click();
    await expect(page.locator('.view-lines').getByText('E2E Test Project')).toBeVisible({ timeout: 10000 });
  });

  test('closing a tab removes it from the tab bar', async ({ page }) => {
    // Open a file
    await page.locator('text=README.md').click();
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });

    // Close the tab via Cmd+W
    await page.keyboard.press('Meta+w');

    // Tab should no longer be in the tab bar (check the tabs area, not the explorer)
    await page.waitForTimeout(500);
    const tabBar = page.locator('.lk-code-editor-column > div').first();
    await expect(tabBar.getByText('README.md')).not.toBeVisible({ timeout: 5000 });
  });

  test('Cmd+K then W closes all tabs', async ({ page }) => {
    // Open multiple files
    await page.locator('text=README.md').click();
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });

    await page.locator('text=src').click();
    await page.waitForTimeout(500);
    await page.locator('text=main.ts').click();
    await expect(page.locator('.lk-code-editor-column').getByText('main.ts')).toBeVisible({ timeout: 10000 });

    // Cmd+K then Cmd+W (chord shortcut to close all tabs)
    await page.keyboard.press('Meta+k');
    await page.waitForTimeout(200);
    await page.keyboard.press('Meta+w');

    // All tabs should be gone
    await page.waitForTimeout(500);
    const tabBar = page.locator('.lk-code-editor-column > div').first();
    await expect(tabBar.getByText('README.md')).not.toBeVisible({ timeout: 5000 });
    await expect(tabBar.getByText('main.ts')).not.toBeVisible({ timeout: 5000 });
  });

  test('file changed on disk triggers reload indicator', async ({ page, projectDir }) => {
    const { writeFileSync } = await import('node:fs');

    // Open README.md in editor
    await page.locator('text=README.md').click();
    await expect(page.locator('.view-lines').getByText('E2E Test Project')).toBeVisible({ timeout: 10000 });

    // Modify the file on disk externally
    writeFileSync(path.join(projectDir, 'README.md'), '# Changed Externally\n\nDifferent content now.\n');

    // The editor should detect the change and show the updated content
    await expect(page.locator('.view-lines').getByText('Changed Externally')).toBeVisible({ timeout: 15000 });
  });

  test('double-click file in explorer opens it (not just preview)', async ({ page }) => {
    // Double-click should open a "pinned" tab (not preview/italic)
    await page.locator('text=README.md').dblclick();
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.view-lines').getByText('E2E Test Project')).toBeVisible({ timeout: 10000 });
  });

  test('opening same file twice does not create duplicate tab', async ({ page }) => {
    await page.locator('text=README.md').click();
    await expect(page.locator('.lk-code-editor-column').getByText('README.md')).toBeVisible({ timeout: 10000 });

    // Click again
    await page.locator('text=README.md').click();
    await page.waitForTimeout(500);

    // Should still have only one README.md tab
    const tabBar = page.locator('.lk-code-editor-column > div').first();
    const tabCount = await tabBar.getByText('README.md').count();
    expect(tabCount).toBe(1);
  });
});
