import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** Waits until the project-scoped explorer is mounted and the fixture README is listed. */
export async function waitForCodeExplorer(page: Page): Promise<void> {
  await page.getByRole('complementary', { name: 'Arquivos do projeto' }).waitFor({ state: 'visible', timeout: 20_000 });
  await page.getByRole('button', { name: 'Abrir arquivo README.md' }).waitFor({ state: 'visible', timeout: 20_000 });
}

export async function expandExplorerFolder(page: Page, folderName: string, childFile?: string): Promise<void> {
  const expand = page.getByRole('button', { name: `Expandir pasta ${folderName}` });
  if (await expand.isVisible().catch(() => false)) {
    await expand.click();
    await page.getByRole('button', { name: `Recolher pasta ${folderName}` }).waitFor({ state: 'visible', timeout: 15_000 });
  } else {
    const folderRow = page.getByRole('button', { name: new RegExp(`pasta ${folderName}$`) });
    if (await folderRow.isVisible().catch(() => false)) {
      await folderRow.click();
    }
  }

  if (childFile) {
    await page.getByRole('button', { name: `Abrir arquivo ${childFile}` }).waitFor({ state: 'visible', timeout: 10_000 });
  }
}

export async function openExplorerFile(page: Page, fileName: string): Promise<void> {
  await page.getByRole('button', { name: `Abrir arquivo ${fileName}` }).click();
}

export function codeChatPanel(page: Page) {
  return page.locator('#code-chat-panel');
}

export async function ensureCodeChatOpen(page: Page): Promise<void> {
  const panel = codeChatPanel(page);
  if (!(await panel.isVisible().catch(() => false))) {
    const showCowork = page.getByRole('button', { name: 'Mostrar painel do Cowork' });
    if (await showCowork.isVisible().catch(() => false)) await showCowork.click();
    const newChat = page.getByRole('button', { name: 'Novo chat' });
    if (await newChat.isVisible().catch(() => false)) await newChat.click();
  }
  await panel.waitFor({ state: 'visible', timeout: 10_000 });
}

export function editorTabBar(page: Page) {
  return page.getByRole('tablist', { name: 'Open files' });
}

export async function expectEditorTab(page: Page, fileName: string): Promise<void> {
  await expect(editorTabBar(page).getByText(fileName, { exact: true })).toBeVisible();
}

export function fileSearchInput(page: Page) {
  return page.getByRole('textbox', { name: 'Buscar arquivos no projeto' });
}

export async function pickCoworkAgent(page: Page, agentName: string): Promise<void> {
  await page.reload();
  await waitForCodeExplorer(page);
  await ensureCodeChatOpen(page);
  await page.getByRole('button', { name: 'Iniciar novo trabalho' }).click();
  await page.getByRole('button', { name: 'Selecionar modo Chat' }).click();
  await page
    .getByRole('menuitem')
    .filter({ has: page.getByText(agentName, { exact: true }) })
    .first()
    .click();
  await expect(codeChatPanel(page).locator('textarea')).toBeEnabled({ timeout: 10_000 });
}

export function explorerFile(page: Page, fileName: string) {
  return page.getByRole('button', { name: `Abrir arquivo ${fileName}` });
}

export function explorerFolder(page: Page, folderName: string) {
  return page.getByRole('button', { name: new RegExp(`pasta ${folderName}$`) });
}
