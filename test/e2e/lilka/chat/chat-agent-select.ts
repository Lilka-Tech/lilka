import { expect, type Page } from '@playwright/test';

/** Compact chat composer agent `<select>` (replaces legacy combobox labeled "Agent:"). */
export async function selectChatAgent(page: Page, agentId: string): Promise<void> {
  const select = page.locator('select.lk-select').first();
  if ((await select.count()) === 0) return;
  await expect(select).toBeVisible({ timeout: 20_000 });
  const current = await select.inputValue().catch(() => '');
  if (current !== agentId) {
    await select.selectOption(agentId);
  }
}
