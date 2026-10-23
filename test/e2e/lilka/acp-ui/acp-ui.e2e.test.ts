import { expect, test } from '@playwright/test';

test.describe('ACP UI fixes (real Chromium)', () => {
  test('chat: ready ACP session shows inline native options and no "Configure agent" link', async ({ page }) => {
    await page.goto('/');
    const chat = page.getByTestId('chat-bar');
    await expect(chat).toBeVisible();

    // With a ready session, only the ACP option controls are shown — no loose status text
    // ("… · Session ready") and no "Model"/"Session Mode" label text between the controls.
    await expect(chat.getByRole('status')).toHaveCount(0);
    await expect(chat).not.toContainText(/Session ready|Sessão pronta/i);

    // ACP-native option fields (model, effort, mode) render inline as selects (labelled via aria).
    await expect(chat.locator('select')).toHaveCount(3);
    await expect(chat.getByLabel('Modelo')).toBeVisible();
    await expect(chat.getByLabel('Esforço')).toBeVisible();
    await expect(chat.getByLabel('ACP mode')).toBeVisible();

    // The model select is seeded from the ACP's current value.
    await expect(chat.getByLabel('Modelo')).toHaveValue('gpt-5');

    // No persistent "Configure agent" link in the ready state.
    await expect(chat.getByRole('link', { name: /Configure agent|Configurar agente/i })).toHaveCount(0);

    // Changing a value updates the control (interactive).
    await chat.getByLabel('Esforço').selectOption('high');
    await expect(chat.getByLabel('Esforço')).toHaveValue('high');
  });

  test('does not expose obsolete profile ACP routing', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Connected accounts' })).toBeVisible();
    await expect(page.getByTestId('connected-accounts').locator('select')).toHaveCount(0);
  });
});
