import { expect, openAgentDraft, test } from './chat-fixture';

for (const viewport of [
  { width: 1360, height: 950 },
  { width: 390, height: 844 },
]) {
  test(`closed operational chat suspends and resumes the same filesystem action at ${viewport.width}px`, async ({ page }) => {
    const duplicateKeys: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Encountered two children with the same key')) duplicateKeys.push(message.text());
    });
    await page.setViewportSize(viewport);
    await openAgentDraft(page, 'Closed Browser Agent');
    await page.getByRole('combobox', { name: /^Agent:/ }).selectOption({ label: 'Closed Browser Agent' });
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Find the directory in my project');
    await page.getByRole('textbox', { name: 'Message', exact: true }).press('Enter');
    const form = page.getByRole('form', { name: 'Required operational input' });
    await expect(form).toBeVisible({ timeout: 20000 });
    const nextRun = async () => {
      const response = await page.waitForResponse((response) => response.url().includes('messageRouter.queryLatestConversationGeneration'));
      const payload = await response.json();
      return (Array.isArray(payload) ? payload : [payload]).map((item) => item.result?.data).find((item) => item?.executorKind === 'closed');
    };
    const waiting = await nextRun();
    expect(waiting.status).toBe('waiting_input');
    expect(waiting.effectCount).toBe(0);
    await form.getByLabel('folder', { exact: true }).selectOption({ label: 'regression-target' });
    await form.getByRole('button', { name: 'Resume operation' }).click();
    await expect(form).toBeHidden({ timeout: 20000 });
    await expect(page.getByText('completed: done', { exact: true })).toBeVisible({ timeout: 20000 });
    const conclusion = page.getByRole('status').filter({ hasText: 'completed: done' });
    await expect(conclusion).toContainText('regression-target');
    await expect(conclusion.locator('pre')).toBeVisible();
    const completed = await nextRun();
    expect(completed.runId).toBe(waiting.runId);
    expect(completed.effectCount).toBe(1);
    expect(completed.closedTrace.at(-1)).toMatchObject({ questionKind: 'noul', probabilityThreshold: 0.5, outcome: 'done' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.reload();
    await expect(page.getByText('completed: done', { exact: true })).toBeVisible({ timeout: 20000 });
    expect(duplicateKeys).toEqual([]);
  });
}
