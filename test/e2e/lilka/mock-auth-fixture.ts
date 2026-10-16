import { expect, type Page } from '@playwright/test';

const MOCK_USER = {
  name: 'E2E User',
  email: 'e2e@lilka.local',
  provider: 'email' as const,
};

/** Local mock login gate shown when no session exists in the Vite E2E shell. */
export async function ensureMockSignedIn(page: Page): Promise<void> {
  await page.addInitScript((user) => {
    localStorage.setItem('lilka:mock-user', JSON.stringify(user));
  }, MOCK_USER);

  await page.goto('/projects', { waitUntil: 'domcontentloaded' });

  const loginHeading = page.getByRole('heading', { name: /Sign in to Lilka|Entrar na Lilka/i });
  if (await loginHeading.isVisible({ timeout: 4_000 }).catch(() => false)) {
    await page.getByRole('button', { name: /Sign in with email|Entrar com e-mail/i }).click();
    await expect(loginHeading).not.toBeVisible({ timeout: 20_000 });
  }
}
