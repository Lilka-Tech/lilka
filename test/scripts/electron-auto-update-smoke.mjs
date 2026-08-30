import { chromium } from '@playwright/test';

const endpoint = `http://127.0.0.1:${process.env.LILKA_AUTO_UPDATE_SMOKE_CDP_PORT ?? '9224'}`;
const deadline = Date.now() + 120_000;
let browser;

while (!browser && Date.now() < deadline) {
  try {
    browser = await chromium.connectOverCDP(endpoint);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

if (!browser) throw new Error(`Electron CDP did not become ready at ${endpoint}`);

try {
  const context = browser.contexts()[0];
  const page = context?.pages().find((candidate) => candidate.url().includes('localhost:5173')) ?? context?.pages()[0];
  if (!page) throw new Error('Electron renderer page was not exposed through CDP');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(() => Boolean(window.electronAPI?.getAutoUpdateState));

  const result = await page.evaluate(async () => ({
    url: location.href,
    state: await window.electronAPI.getAutoUpdateState(),
    noticeVisible: Boolean(document.querySelector('.lk-auto-update-notice')),
  }));

  if (result.state.status !== 'unavailable') throw new Error(`Unpackaged updater must be unavailable, got ${result.state.status}`);
  if (result.noticeVisible) throw new Error('Auto-update notice must stay hidden when updater is unavailable');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
