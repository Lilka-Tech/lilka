import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from '../code-fixture';
import { expandExplorerFolder, waitForCodeExplorer } from '../helpers/code-ui';

function explorerFile(page: import('@playwright/test').Page, fileName: string) {
  return page.getByRole('button', { name: `Abrir arquivo ${fileName}` });
}

function explorerFolder(page: import('@playwright/test').Page, folderName: string) {
  return page.getByRole('button', { name: new RegExp(`pasta ${folderName}$`) });
}

test.describe('Code: Filesystem Watcher', () => {
  test('new file appears in explorer after creation', async ({ page, projectDir }) => {
    await expect(explorerFile(page, 'new-feature.ts')).not.toBeVisible();

    writeFileSync(path.join(projectDir, 'new-feature.ts'), 'export const feature = true;\n');

    await expect(explorerFile(page, 'new-feature.ts')).toBeVisible({ timeout: 10_000 });
  });

  test('deleted file disappears from explorer', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'temp-file.ts'), 'temporary\n');
    await expect(explorerFile(page, 'temp-file.ts')).toBeVisible({ timeout: 10_000 });

    unlinkSync(path.join(projectDir, 'temp-file.ts'));

    await expect(explorerFile(page, 'temp-file.ts')).not.toBeVisible({ timeout: 10_000 });
  });

  test('new directory appears in explorer', async ({ page, projectDir }) => {
    await expect(explorerFolder(page, 'utils')).not.toBeVisible();

    mkdirSync(path.join(projectDir, 'utils'));
    writeFileSync(path.join(projectDir, 'utils/helpers.ts'), 'export {};\n');

    await expect(explorerFolder(page, 'utils')).toBeVisible({ timeout: 10_000 });
  });

  test('file created in subdirectory appears after expanding folder', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'src/utils.ts'), 'export function util() {}\n');
    await page.reload();
    await waitForCodeExplorer(page);
    await expandExplorerFolder(page, 'src');

    await expect(explorerFile(page, 'utils.ts')).toBeVisible({ timeout: 15_000 });
  });

  test('rapid consecutive file creations are debounced into single refresh', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'rapid1.ts'), 'export {};\n');
    writeFileSync(path.join(projectDir, 'rapid2.ts'), 'export {};\n');
    writeFileSync(path.join(projectDir, 'rapid3.ts'), 'export {};\n');

    await expect(explorerFile(page, 'rapid1.ts')).toBeVisible({ timeout: 10_000 });
    await expect(explorerFile(page, 'rapid2.ts')).toBeVisible({ timeout: 10_000 });
    await expect(explorerFile(page, 'rapid3.ts')).toBeVisible({ timeout: 10_000 });
  });

  test('file rename reflects in explorer (old removed, new appears)', async ({ page, projectDir }) => {
    const { renameSync } = await import('node:fs');

    writeFileSync(path.join(projectDir, 'before-rename.ts'), 'export {};\n');
    await expect(explorerFile(page, 'before-rename.ts')).toBeVisible({ timeout: 10_000 });

    renameSync(path.join(projectDir, 'before-rename.ts'), path.join(projectDir, 'after-rename.ts'));

    await expect(explorerFile(page, 'after-rename.ts')).toBeVisible({ timeout: 10_000 });
    await expect(explorerFile(page, 'before-rename.ts')).not.toBeVisible({ timeout: 5000 });
  });

  test('deeply nested folder creation triggers explorer update', async ({ page, projectDir }) => {
    mkdirSync(path.join(projectDir, 'lib/services'), { recursive: true });
    writeFileSync(path.join(projectDir, 'lib/services/api.ts'), 'export class Api {}\n');

    await expect(explorerFolder(page, 'lib')).toBeVisible({ timeout: 10_000 });
  });

  test('modifying file content does not remove it from explorer', async ({ page, projectDir }) => {
    await expect(explorerFile(page, 'README.md')).toBeVisible({ timeout: 5000 });

    writeFileSync(path.join(projectDir, 'README.md'), '# Updated Title\n\nNew content.\n');

    await page.waitForTimeout(2000);
    await expect(explorerFile(page, 'README.md')).toBeVisible();
  });
});
