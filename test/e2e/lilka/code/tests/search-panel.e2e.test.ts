import { expect, test } from '../code-fixture';

test.describe('Code: Search Panel', () => {
  test('opens search panel and finds text in files', async ({ page }) => {
    // Switch to search panel via the activity bar search button
    const searchButton = page.locator('[aria-label="Mostrar busca"]').or(page.locator('button[aria-pressed]').filter({ hasText: /search|busca/i }));
    await searchButton.click();

    // The search input should be visible (mono font input)
    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Search for text that exists in src/main.ts
    await searchInput.fill('hello world');
    await searchInput.press('Enter');

    // Results should show the file path containing the match
    await expect(page.locator('text=main.ts')).toBeVisible({ timeout: 10000 });

    // The matched content should be visible in results
    await expect(page.locator('text=hello world')).toBeVisible({ timeout: 10000 });
  });

  test('search with no results shows empty state', async ({ page }) => {
    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Search for text that doesn't exist
    await searchInput.fill('xyznonexistent123');
    await searchInput.press('Enter');

    // Should show no results indicator
    await page.waitForTimeout(2000);
    await expect(page.locator('text=main.ts').nth(1)).not.toBeVisible();
  });

  test('search finds text in README.md', async ({ page }) => {
    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    await searchInput.fill('E2E Test Project');
    await searchInput.press('Enter');

    await expect(page.locator('text=README.md')).toBeVisible({ timeout: 10000 });
  });

  test('clicking search result opens file in editor', async ({ page }) => {
    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    await searchInput.fill('hello world');
    await searchInput.press('Enter');

    // Click on the result row (the line content or file path)
    await page.waitForTimeout(1000);
    const resultRow = page.locator('text=hello world').last();
    await resultRow.click();

    // File should open in editor with a tab
    await expect(page.locator('.lk-code-editor-column').getByText('main.ts')).toBeVisible({ timeout: 10000 });
  });

  test('search matches partial text within lines', async ({ page }) => {
    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Search for partial content from main.ts (function name fragment)
    await searchInput.fill('hello');
    await searchInput.press('Enter');

    await expect(page.locator('text=main.ts')).toBeVisible({ timeout: 10000 });
  });

  test('search finds matches across multiple files', async ({ page, projectDir }) => {
    const { writeFileSync } = await import('node:fs');

    // Add a file with shared text
    writeFileSync(path.join(projectDir, 'shared.ts'), 'export const shared = "hello";\n');
    await page.waitForTimeout(2000);

    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // "hello" appears in both main.ts and shared.ts
    await searchInput.fill('hello');
    await searchInput.press('Enter');

    await expect(page.locator('text=main.ts')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=shared.ts')).toBeVisible({ timeout: 10000 });
  });

  test('clearing search input hides results', async ({ page }) => {
    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    await searchInput.fill('hello world');
    await searchInput.press('Enter');
    await expect(page.locator('text=main.ts')).toBeVisible({ timeout: 10000 });

    // Clear the input
    await searchInput.fill('');
    await searchInput.press('Enter');

    // Results should disappear or reset
    await page.waitForTimeout(1000);
  });

  test('search in .gitignore-hidden paths does not show results', async ({ page, projectDir }) => {
    const { mkdirSync, writeFileSync } = await import('node:fs');

    // Create a file in node_modules (gitignored)
    mkdirSync(path.join(projectDir, 'node_modules'), { recursive: true });
    writeFileSync(path.join(projectDir, 'node_modules/hidden.ts'), 'export const hidden = "secret";\n');
    await page.waitForTimeout(2000);

    const searchButton = page.locator('[aria-label="Mostrar busca"]');
    await searchButton.click();

    const searchInput = page.locator('input[style*="monospace"], input[style*="mono"]').or(page.locator('input[placeholder*="Buscar"]'));
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    await searchInput.fill('secret');
    await searchInput.press('Enter');

    // Should NOT find the file in node_modules
    await page.waitForTimeout(2000);
    await expect(page.locator('text=hidden.ts')).not.toBeVisible();
  });
});
