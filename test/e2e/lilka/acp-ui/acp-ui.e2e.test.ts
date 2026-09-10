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

  test('connected accounts: only registry ACPs are shown, no legacy "ACP —" rows', async ({ page }) => {
    await page.goto('/');
    const accounts = page.getByTestId('connected-accounts');
    await expect(accounts).toBeVisible();

    // The per-backend mapping labels are the section rows. There is exactly one select per
    // real registry backend (OpenCode, Cursor) — the legacy "ACP — …" row is dropped.
    await expect(accounts.locator('select')).toHaveCount(2);
    await expect(accounts.getByLabel('Local ACP for OpenCode')).toBeVisible();
    await expect(accounts.getByLabel('Local ACP for Cursor')).toBeVisible();

    // The stale legacy duplicate must not appear as a row label.
    await expect(accounts.getByLabel(/Local ACP for ACP — /)).toHaveCount(0);
  });
});
