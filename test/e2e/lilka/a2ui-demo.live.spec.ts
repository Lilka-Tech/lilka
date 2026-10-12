import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';

const metaPath = join(process.cwd(), 'temp/a2ui-demo.json');

test.describe('A2UI demo (Firefox, dev stack)', () => {
  test('renderiza superfície A2UI na conversa demo', async ({ page }) => {
    test.skip(!existsSync(metaPath), 'Rode test/scripts/seed-a2ui-demo.ts após start:dev');

    const meta = JSON.parse(readFileSync(metaPath, 'utf-8')) as { url: string; title?: string };
    const chatPath = new URL(meta.url).pathname + new URL(meta.url).search;

    await page.goto(chatPath, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const signIn = page.getByRole('button', { name: /Sign in with email|Entrar com e-mail/i });
    if (await signIn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await signIn.click();
      await page.waitForURL(/\/projects\//, { timeout: 60_000 });
      await page.goto(chatPath, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    }

    await page.waitForSelector('textarea[aria-label="Message"]:not([disabled])', { timeout: 120_000 });
    await page.getByRole('button', { name: meta.title ?? /Demo A2UI/i }).click();

    const messagesRegion = page.getByRole('region', {
      name: /Conversation messages|Mensagens de conversa|Mensagens da conversa/i,
    });
    await expect(messagesRegion).toBeVisible({ timeout: 60_000 });
    await expect(messagesRegion.getByText(/cartão interativo|A2UI/i).first()).toBeVisible({ timeout: 60_000 });

    const a2uiRegion = page.getByRole('region', {
      name: /Agent-generated interface|Interface gerada pelo agente|Interfaz generada/i,
    });
    await expect(a2uiRegion).toBeVisible({ timeout: 60_000 });
    await expect(a2uiRegion.getByText(/Demonstração A2UI|Demo A2UI/i)).toBeVisible({ timeout: 60_000 });

    mkdirSync(join(process.cwd(), 'temp'), { recursive: true });
    await page.screenshot({ path: join(process.cwd(), 'temp/a2ui-demo-firefox.png'), fullPage: true });
  });
});
