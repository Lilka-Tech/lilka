import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** Waits until the project-scoped explorer is mounted and the fixture README is listed. */
export async function waitForCodeExplorer(page: Page): Promise<void> {
  await page.getByRole('complementary', { name: 'Arquivos do Code' }).waitFor({ state: 'visible', timeout: 20_000 });
  await page.getByRole('button', { name: 'Abrir arquivo README.md' }).waitFor({ state: 'visible', timeout: 20_000 });
}

export async function openExplorerFile(page: Page, fileName: string): Promise<void> {
  await page.getByRole('button', { name: `Abrir arquivo ${fileName}` }).click();
}

export async function expandExplorerFolder(page: Page, folderName: string): Promise<void> {
  const expand = page.getByRole('button', { name: `Expandir pasta ${folderName}` });
  if (await expand.isVisible().catch(() => false)) {
    await expand.click();
    return;
  }
  const folderRow = page.getByRole('button', { name: new RegExp(`pasta ${folderName}$`) });
  if (await folderRow.isVisible().catch(() => false)) {
    await folderRow.click();
  }
}

export function codeChatPanel(page: Page) {
  return page.locator('#code-chat-panel');
}

export async function ensureCodeChatOpen(page: Page): Promise<void> {
  const panel = codeChatPanel(page);
  if (!(await panel.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Abrir chat' }).first().click();
  }
  await panel.waitFor({ state: 'visible', timeout: 10_000 });
}

export function editorTabBar(page: Page) {
  return page.getByRole('tablist', { name: 'Open files' });
}

export async function expectEditorTab(page: Page, fileName: string): Promise<void> {
  await expect(editorTabBar(page).getByText(fileName, { exact: true })).toBeVisible();
}
