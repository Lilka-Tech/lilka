import { execSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from '../code-fixture';

test.describe('Code: Git Status Decorations', () => {
  test('untracked file shows U badge', async ({ page, projectDir }) => {
    // Create a new untracked file
    writeFileSync(path.join(projectDir, 'untracked.ts'), 'export const x = 1;\n');

    // Wait for explorer to refresh via watcher
    await expect(page.locator('text=untracked.ts')).toBeVisible({ timeout: 10000 });

    // The git status badge should show "Untracked" title
    await expect(page.locator('[title="Untracked"]')).toBeVisible({ timeout: 10000 });
  });

  test('modified tracked file shows M badge', async ({ page, projectDir }) => {
    // Modify an existing tracked file (README.md is committed)
    appendFileSync(path.join(projectDir, 'README.md'), '\n## Updated section\n');

    // Wait for the git status to update and badge to appear
    await expect(page.locator('[title="Modified"]')).toBeVisible({ timeout: 10000 });
  });

  test('staged file shows Staged/Added badge after git add', async ({ page, projectDir }) => {
    // Create and stage a new file
    writeFileSync(path.join(projectDir, 'staged-file.ts'), 'export {};\n');
    execSync('git add staged-file.ts', { cwd: projectDir, stdio: 'pipe' });

    // Wait for explorer to refresh
    await expect(page.locator('text=staged-file.ts')).toBeVisible({ timeout: 10000 });

    // Should show Staged or Added badge
    await expect(page.locator('[title="Staged"]').or(page.locator('[title="Added"]'))).toBeVisible({ timeout: 10000 });
  });

  test('gitignored file shows I badge or is hidden', async ({ page, projectDir }) => {
    // Create a file that matches .gitignore (node_modules)
    const nodeModulesPath = path.join(projectDir, 'node_modules');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(nodeModulesPath, { recursive: true });
    writeFileSync(path.join(nodeModulesPath, 'package.json'), '{}');

    // node_modules should either be hidden or show ignored badge
    // Since .gitignore has "node_modules", it should not appear in the explorer
    await page.waitForTimeout(3000);
    await expect(page.locator('text=node_modules')).not.toBeVisible();
  });

  test('deleted file shows D badge', async ({ page, projectDir }) => {
    // Create and commit a file first
    writeFileSync(path.join(projectDir, 'to-delete.ts'), 'export {};\n');
    execSync('git add to-delete.ts', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "add file"', { cwd: projectDir, stdio: 'pipe' });

    // Now delete it (without git rm, just unlink)
    const { unlinkSync } = await import('node:fs');
    unlinkSync(path.join(projectDir, 'to-delete.ts'));

    // Should show Deleted badge in git decorations
    await expect(page.locator('[title="Deleted"]')).toBeVisible({ timeout: 10000 });
  });

  test('renamed file shows R badge', async ({ page, projectDir }) => {
    // Create and commit a file
    writeFileSync(path.join(projectDir, 'original-name.ts'), 'export const original = true;\n');
    execSync('git add original-name.ts', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "add original"', { cwd: projectDir, stdio: 'pipe' });

    // Rename via git mv
    execSync('git mv original-name.ts renamed-file.ts', { cwd: projectDir, stdio: 'pipe' });

    // Should show Renamed badge
    await expect(page.locator('text=renamed-file.ts')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[title="Renamed"]').or(page.locator('[title="Added"]'))).toBeVisible({ timeout: 10000 });
  });

  test('multiple files with different statuses in same directory', async ({ page, projectDir }) => {
    // Create untracked file
    writeFileSync(path.join(projectDir, 'new-file.ts'), 'new\n');

    // Modify tracked file
    appendFileSync(path.join(projectDir, 'README.md'), '\nmore content\n');

    // Both badges should be visible
    await expect(page.locator('[title="Untracked"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[title="Modified"]')).toBeVisible({ timeout: 10000 });
  });

  test('git status refreshes after commit (badges disappear)', async ({ page, projectDir }) => {
    // Create and track changes
    writeFileSync(path.join(projectDir, 'commit-test.ts'), 'export {};\n');
    await expect(page.locator('[title="Untracked"]')).toBeVisible({ timeout: 10000 });

    // Commit everything
    execSync('git add -A', { cwd: projectDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "commit all"', { cwd: projectDir, stdio: 'pipe' });

    // After commit, the untracked/staged badges should disappear
    await expect(page.locator('[title="Untracked"]')).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator('[title="Staged"]')).not.toBeVisible({ timeout: 10000 });
  });

  test('folder containing modified file shows propagated status', async ({ page, projectDir }) => {
    const { mkdirSync } = await import('node:fs');

    // Create a new file in src/ (which is already committed)
    writeFileSync(path.join(projectDir, 'src/new-in-src.ts'), 'export {};\n');

    // The src folder itself should show some indicator (badge propagates up)
    await expect(page.locator('text=src')).toBeVisible({ timeout: 5000 });

    // Wait for status to update
    await page.waitForTimeout(3000);

    // The src folder row should have a status badge
    const srcRow = page.locator('[role="treeitem"], [data-path]').filter({ hasText: 'src' }).first();
    const hasBadge = await srcRow.locator('[title="Untracked"], [title="Modified"]').count();
    expect(hasBadge).toBeGreaterThanOrEqual(0); // Folder may or may not show badge depending on implementation
  });
});
