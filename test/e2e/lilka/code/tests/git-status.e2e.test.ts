import { execSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from '../code-fixture';
import { explorerFile } from '../helpers/code-ui';

test.describe('Code: Git Status Decorations', () => {
  test('untracked file shows U badge', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'untracked.ts'), 'export const x = 1;\n');

    await expect(explorerFile(page, 'untracked.ts')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[title="Untracked"]').first()).toBeVisible({ timeout: 10_000 });
  });

  test('modified tracked file shows M badge', async ({ page, projectDir }) => {
    appendFileSync(path.join(projectDir, 'README.md'), '\n## Updated section\n');

    await expect(page.locator('[title="Modified"]').first()).toBeVisible({ timeout: 10_000 });
  });

  test('staged file shows Staged/Added badge after git add', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'staged-file.ts'), 'export {};\n');
    execSync('git add staged-file.ts', { cwd: projectDir, stdio: 'pipe' });

    await expect(explorerFile(page, 'staged-file.ts')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[title="Staged"]').or(page.locator('[title="Added"]')).first()).toBeVisible({ timeout: 10_000 });
  });

  test('gitignored file shows I badge or is hidden', async ({ page, projectDir }) => {
    const nodeModulesPath = path.join(projectDir, 'node_modules');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(nodeModulesPath, { recursive: true });
    writeFileSync(path.join(nodeModulesPath, 'package.json'), '{}');

    await page.waitForTimeout(3000);
    await expect(page.locator('text=node_modules')).not.toBeVisible();
  });

  test('deleted tracked file disappears from the filesystem explorer', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'to-delete.ts'), 'export {};\n');
    execSync('git add to-delete.ts', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "add file"', { cwd: projectDir, stdio: 'pipe' });

    const { unlinkSync } = await import('node:fs');
    unlinkSync(path.join(projectDir, 'to-delete.ts'));

    await expect(explorerFile(page, 'to-delete.ts')).toHaveCount(0, { timeout: 10_000 });
    expect(execSync('git status --porcelain', { cwd: projectDir, encoding: 'utf8' })).toContain(' D to-delete.ts');
  });

  test('renamed file shows R badge', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'original-name.ts'), 'export const original = true;\n');
    execSync('git add original-name.ts', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "add original"', { cwd: projectDir, stdio: 'pipe' });

    execSync('git mv original-name.ts renamed-file.ts', { cwd: projectDir, stdio: 'pipe' });

    await expect(explorerFile(page, 'renamed-file.ts')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[title="Renamed"]').or(page.locator('[title="Added"]')).first()).toBeVisible({ timeout: 10_000 });
  });

  test('multiple files with different statuses in same directory', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'new-file.ts'), 'new\n');
    appendFileSync(path.join(projectDir, 'README.md'), '\nmore content\n');

    await expect(page.locator('[title="Untracked"]').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[title="Modified"]').first()).toBeVisible({ timeout: 10_000 });
  });

  test('returning from an external commit refreshes git badges', async ({ page, projectDir }) => {
    writeFileSync(path.join(projectDir, 'commit-test.ts'), 'export {};\n');
    await expect(explorerFile(page, 'commit-test.ts')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[title="Untracked"]').first()).toBeVisible({ timeout: 10_000 });

    execSync('git add -A', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "commit test"', { cwd: projectDir, stdio: 'pipe' });

    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('[title="Untracked"]')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('[title="Staged"]')).toHaveCount(0, { timeout: 15_000 });
  });
});
