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

    await page.keyboard.press('ControlOrMeta+w');

    await page.waitForTimeout(500);
    await expect(editorTabBar(page).getByText('README.md', { exact: true })).not.toBeVisible({ timeout: 5000 });
  });

  test('closing all tabs clears the tab bar', async ({ page }) => {
    await openExplorerFile(page, 'README.md');
    await expectEditorTab(page, 'README.md');

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');
    await expectEditorTab(page, 'main.ts');

    await page.getByRole('button', { name: 'Close README.md' }).click();
    await page.getByRole('button', { name: 'Close main.ts' }).click();

    await expect(editorTabBar(page).getByText('README.md', { exact: true })).not.toBeVisible({ timeout: 5000 });
    await expect(editorTabBar(page).getByText('main.ts', { exact: true })).not.toBeVisible({ timeout: 5000 });
  });

  test('file changed on disk reloads open editor content', async ({ page, projectDir }) => {
    const { writeFileSync } = await import('node:fs');

    await expandExplorerFolder(page, 'src');
    await openExplorerFile(page, 'main.ts');
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10_000 });

    writeFileSync(path.join(projectDir, 'src/main.ts'), 'export function updated() { return "changed"; }\n');

    await expect(page.locator('.view-lines').getByText('updated')).toBeAttached({ timeout: 15_000 });
    // Changes can take focus after a disk write; returning to Files shows the refreshed editor.
    await page.getByRole('toolbar', { name: 'Side panel view' }).getByRole('button', { name: 'Files', exact: true }).click();
    await editorTabBar(page).getByText('main.ts', { exact: true }).click();
    await expect(page.locator('.view-lines').getByText('updated')).toBeVisible();
  });

  test('double-click file in explorer opens it (not just preview)', async ({ page }) => {
    await page.getByRole('button', { name: 'Open file README.md' }).dblclick();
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
