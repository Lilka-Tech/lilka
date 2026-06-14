import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from '../code-fixture';

test.describe('Code: Filesystem Watcher', () => {
  test('new file appears in explorer after creation', async ({ page, projectDir }) => {
    // Verify the file doesn't exist yet
    await expect(page.locator('text=new-feature.ts')).not.toBeVisible();

    // Create a new file in the project directory
    writeFileSync(path.join(projectDir, 'new-feature.ts'), 'export const feature = true;\n');

    // Wait for the watcher to trigger and explorer to refresh
    await expect(page.locator('text=new-feature.ts')).toBeVisible({ timeout: 10000 });
  });

  test('deleted file disappears from explorer', async ({ page, projectDir }) => {
    // Create file first
    writeFileSync(path.join(projectDir, 'temp-file.ts'), 'temporary\n');
    await expect(page.locator('text=temp-file.ts')).toBeVisible({ timeout: 10000 });

    // Delete the file
    unlinkSync(path.join(projectDir, 'temp-file.ts'));

    // Should disappear from explorer
    await expect(page.locator('text=temp-file.ts')).not.toBeVisible({ timeout: 10000 });
  });

  test('new directory appears in explorer', async ({ page, projectDir }) => {
    await expect(page.locator('text=utils')).not.toBeVisible();

    mkdirSync(path.join(projectDir, 'utils'));
    writeFileSync(path.join(projectDir, 'utils/helpers.ts'), 'export {};\n');

    await expect(page.locator('text=utils')).toBeVisible({ timeout: 10000 });
  });

  test('file created in subdirectory appears after expanding folder', async ({ page, projectDir }) => {
    // src/ folder should already exist - expand it if needed
    const srcFolder = page.locator('text=src');
    await expect(srcFolder).toBeVisible({ timeout: 5000 });

    // Create new file in src/
    writeFileSync(path.join(projectDir, 'src/utils.ts'), 'export function util() {}\n');

    // Click to expand src folder if not already expanded
    await srcFolder.click();

    // The new file should appear
    await expect(page.locator('text=utils.ts')).toBeVisible({ timeout: 10000 });
  });

  test('rapid consecutive file creations are debounced into single refresh', async ({ page, projectDir }) => {
    // Create multiple files in rapid succession
    writeFileSync(path.join(projectDir, 'rapid1.ts'), 'export {};\n');
    writeFileSync(path.join(projectDir, 'rapid2.ts'), 'export {};\n');
    writeFileSync(path.join(projectDir, 'rapid3.ts'), 'export {};\n');

    // All files should eventually appear (debounce should not lose events)
    await expect(page.locator('text=rapid1.ts')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=rapid2.ts')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=rapid3.ts')).toBeVisible({ timeout: 10000 });
  });

  test('file rename reflects in explorer (old removed, new appears)', async ({ page, projectDir }) => {
    const { renameSync } = await import('node:fs');

    // Create a file
    writeFileSync(path.join(projectDir, 'before-rename.ts'), 'export {};\n');
    await expect(page.locator('text=before-rename.ts')).toBeVisible({ timeout: 10000 });

    // Rename it
    renameSync(path.join(projectDir, 'before-rename.ts'), path.join(projectDir, 'after-rename.ts'));

    // Old name should disappear, new name should appear
    await expect(page.locator('text=after-rename.ts')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=before-rename.ts')).not.toBeVisible({ timeout: 5000 });
  });

  test('deeply nested folder creation triggers explorer update', async ({ page, projectDir }) => {
    mkdirSync(path.join(projectDir, 'lib/services'), { recursive: true });
    writeFileSync(path.join(projectDir, 'lib/services/api.ts'), 'export class Api {}\n');

    // Top-level "lib" folder should appear
    await expect(page.locator('text=lib')).toBeVisible({ timeout: 10000 });
  });

  test('modifying file content does not remove it from explorer', async ({ page, projectDir }) => {
    // README.md exists
    await expect(page.locator('text=README.md')).toBeVisible({ timeout: 5000 });

    // Modify its content
    writeFileSync(path.join(projectDir, 'README.md'), '# Updated Title\n\nNew content.\n');

    // It should still be visible (not disappear)
    await page.waitForTimeout(2000);
    await expect(page.locator('text=README.md')).toBeVisible();
  });
});
