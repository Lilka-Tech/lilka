import { expect, openAgentDraft, test } from './chat-fixture';

test('attaches a real local file and shows it in the composer', async ({ page }) => {
  await openAgentDraft(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'ci-attachment.txt', mimeType: 'text/plain', buffer: Buffer.from('Deterministic attachment for CI') });
  await expect(page.getByText('ci-attachment.txt', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
});
