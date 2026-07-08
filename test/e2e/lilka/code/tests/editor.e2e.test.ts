import * as path from 'node:path';
import { expect, test } from '../code-fixture';
import { editorTabBar, expandExplorerFolder, expectEditorTab, openExplorerFile } from '../helpers/code-ui';

test.describe('Code: Monaco Editor', () => {
  test('clicking file in explorer opens it in a tab', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');
    await expect(page.getByText('E2E Test Project')).toBeVisible({ timeout: 10_000 });
  });

  test('opening multiple files creates multiple tabs', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');

    await expectEditorTab(page, 'main.ts');
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10_000 });
  });

  test('switching tabs shows correct file content', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expect(page.getByText('E2E Test Project')).toBeVisible({ timeout: 10_000 });

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10_000 });

    await editorTabBar(page).getByText('README.md', { exact: true }).click();
    await expect(page.getByText('E2E Test Project')).toBeVisible({ timeout: 10_000 });
  });

  test('closing a tab removes it from the tab bar', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');

    await page.keyboard.press('Meta+w');

    await page.waitForTimeout(500);
    await expect(editorTabBar(page).getByText('README.md', { exact: true })).not.toBeVisible({ timeout: 5000 });
  });

  test.skip('Cmd+K then W closes all tabs', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');
    await expectEditorTab(page, 'main.ts');

    await editorTabBar(page).click();
    await page.keyboard.press('Meta+k');
    await page.waitForTimeout(100);
    await page.keyboard.press('Meta+w');

    await page.waitForTimeout(500);
    await expect(editorTabBar(page).getByText('README.md', { exact: true })).not.toBeVisible({ timeout: 5000 });
    await expect(editorTabBar(page).getByText('main.ts', { exact: true })).not.toBeVisible({ timeout: 5000 });
  });

  test.skip('file changed on disk triggers reload indicator', async ({ page, projectDir }) => {
    const { writeFileSync } = await import('node:fs');

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10_000 });

    writeFileSync(path.join(projectDir, 'src/main.ts'), 'export function updated() { return "changed"; }\n');

    await expect(page.locator('.view-lines').getByText('updated')).toBeVisible({ timeout: 15_000 });
  });

  test('double-click file in explorer opens it (not just preview)', async ({ page }) => {
    await page.getByRole('button', { name: 'Abrir arquivo README.md' }).dblclick();
    await expectEditorTab(page, 'README.md');
    await expect(page.getByText('E2E Test Project')).toBeVisible({ timeout: 10_000 });
  });

  test('opening same file twice does not create duplicate tab', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');

    await openExplorerFile(page, 'README.md');
    await page.waitForTimeout(500);

    const tabCount = await editorTabBar(page).getByText('README.md', { exact: true }).count();
    expect(tabCount).toBe(1);
  });
});
