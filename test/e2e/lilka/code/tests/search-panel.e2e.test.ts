import { expect, test } from '../code-fixture';
import { expectEditorTab, fileSearchInput } from '../helpers/code-ui';

test.describe('Code: File search field', () => {
  test('finds files by content and opens a match', async ({ page }) => {
    const searchInput = fileSearchInput(page);
    await searchInput.fill('hello world');
    await expect(page.getByRole('listbox', { name: 'Arquivos encontrados' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('option', { name: /main\.ts/ })).toBeVisible({ timeout: 10_000 });

    await page.getByRole('option', { name: /main\.ts/ }).click();
    await expectEditorTab(page, 'main.ts');
    await expect(page.locator('.view-lines').getByText('hello world')).toBeVisible({ timeout: 10_000 });
  });

  test('search with no results shows empty state', async ({ page }) => {
    const searchInput = fileSearchInput(page);
    await searchInput.fill('xyznonexistent123');
    await expect(page.getByRole('listbox', { name: 'Arquivos encontrados' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Nenhum arquivo encontrado')).toBeVisible({ timeout: 10_000 });
  });

  test('search finds README content', async ({ page }) => {
    const searchInput = fileSearchInput(page);
    await searchInput.fill('E2E Test Project');
    await expect(page.getByRole('option', { name: /README\.md/ })).toBeVisible({ timeout: 10_000 });
  });

  test('search finds matches across multiple files', async ({ page, projectDir }) => {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(`${projectDir}/shared.ts`, 'export const shared = "hello";\n');

    const searchInput = fileSearchInput(page);
    await searchInput.fill('hello');
    await expect(page.getByRole('option', { name: /main\.ts/ })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('option', { name: /shared\.ts/ })).toBeVisible({ timeout: 10_000 });
  });
});
