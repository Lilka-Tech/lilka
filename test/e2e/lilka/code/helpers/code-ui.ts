import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** Waits until the project-scoped explorer is mounted and the fixture README is listed. */
export async function waitForCodeExplorer(page: Page): Promise<void> {
  await page.getByRole('toolbar', { name: 'Side panel view' }).getByRole('button', { name: 'Files', exact: true }).click();
  await page.getByRole('complementary', { name: 'Project explorer' }).waitFor({ state: 'visible', timeout: 20_000 });
  await page.getByRole('button', { name: 'Open file README.md' }).waitFor({ state: 'visible', timeout: 20_000 });
}

export async function expandExplorerFolder(page: Page, folderName: string, childFile?: string): Promise<void> {
  await page.getByRole('toolbar', { name: 'Side panel view' }).getByRole('button', { name: 'Files', exact: true }).click();
  const expand = page.getByRole('button', { name: `Expand folder ${folderName}` });
  if (await expand.isVisible().catch(() => false)) {
    await expand.click();
    await page.getByRole('button', { name: `Collapse folder ${folderName}` }).waitFor({ state: 'visible', timeout: 15_000 });
  } else {
    const folderRow = page.getByRole('button', { name: new RegExp(`folder ${folderName}$`) });
    if (await folderRow.isVisible().catch(() => false)) {
      await folderRow.click();
    }
  }

  if (childFile) {
    await page.getByRole('button', { name: `Open file ${childFile}` }).waitFor({ state: 'visible', timeout: 10_000 });
  }
}

export async function openExplorerFile(page: Page, fileName: string): Promise<void> {
  const file = page.getByRole('button', { name: `Open file ${fileName}` });
  if (!(await file.isVisible())) await page.getByRole('toolbar', { name: 'Side panel view' }).getByRole('button', { name: 'Files', exact: true }).click();
  await file.click();
}

export function codeChatPanel(page: Page) {
  return page.getByRole('main', { name: /^Project chat:/ });
}

export async function ensureCodeChatOpen(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Conversations', exact: true }).click();
  await codeChatPanel(page).waitFor({ state: 'visible', timeout: 10_000 });
}

export function editorTabBar(page: Page) {
  return page.getByRole('tablist', { name: 'Open files' });
}

export async function expectEditorTab(page: Page, fileName: string): Promise<void> {
  await expect(editorTabBar(page).getByText(fileName, { exact: true })).toBeVisible();
}

export function fileSearchInput(page: Page) {
  return page.getByRole('textbox', { name: 'Search project files' });
}

export async function pickCoworkAgent(page: Page, agentName: string): Promise<void> {
  await page.reload();
  await waitForCodeExplorer(page);
  await ensureCodeChatOpen(page);
  const agentSelect = codeChatPanel(page).locator('select.lk-select').first();
  await agentSelect.selectOption({ label: agentName });
  await expect(codeChatPanel(page).locator('textarea')).toBeEnabled({ timeout: 10_000 });
}

export function explorerFile(page: Page, fileName: string) {
  return page.getByRole('button', { name: `Open file ${fileName}` });
}

export function explorerFolder(page: Page, folderName: string) {
  return page.getByRole('button', { name: new RegExp(`folder ${folderName}$`) });
}
