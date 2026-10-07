/** Run only against the owned start-memory-learning-ui-fixture server and Electron CDP. */
const { chromium, expect } = require('@playwright/test');
const fs = require('fs');
(async () => {
  const browser = await chromium.connectOverCDP(process.env.LILKA_MEMORY_UI_CDP_URL ?? 'http://127.0.0.1:9339');
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  let account = '11111111-1111-4111-8111-111111111111';
  await page.goto('http://localhost:5135');
  const fixture = await page.evaluate(() => fetch('/__memory-fixture').then((r) => r.json()));
  if (fixture.fixture !== 'memory-noquota-electron' || !fixture.persistent || fixture.projectId !== process.env.LILKA_MEMORY_UI_PROJECT_ID)
    throw new Error('Expected the owned persistent memory fixture and its project');
  async function login(id) {
    account = id;
    await page.evaluate((id) => {
      const now = Date.now();
      const token = 'e30.' + btoa(JSON.stringify({ sub: id, exp: Math.floor(now / 1000) + 3600 })) + '.fixture';
      localStorage.setItem(
        'lilka:api-auth-session',
        JSON.stringify({
          accessToken: token,
          refreshToken: 'fixture-only',
          accessTokenExpiresAt: now + 3600000,
          refreshTokenExpiresAt: now + 86400000,
          user: { sub: id, name: id, email: id + '@fixture.invalid', picture: null },
        }),
      );
    }, id);
    await page.goto('http://localhost:5135/projects?view=settings&section=memory');
    await page.waitForTimeout(1800);
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toBeVisible({ timeout: 30000 });
  }
  async function save(body) {
    const editor = page.getByRole('textbox', { name: 'Markdown memory content' });
    await editor.fill(body);
    await page.getByRole('button', { name: 'Save memory', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save memory', exact: true })).toBeDisabled({ timeout: 15000 });
    await page.reload();
    await expect(editor).toHaveValue(body, { timeout: 20000 });
  }
  const result = {
    environment: 'macOS/Electron',
    readOnly: process.env.LILKA_MEMORY_UI_READ_ONLY === 'true',
    identity: 'synthetic cloud identity fixture; actual local AuthContext/account sync/SQLite/UI',
    checks: [],
  };
  await login('11111111-1111-4111-8111-111111111111');
  if (process.env.LILKA_MEMORY_UI_READ_ONLY !== 'true') await save('# Account A\nPrivate A E04');
  else await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toHaveValue('# Account A\nPrivate A E04');
  result.checks.push(process.env.LILKA_MEMORY_UI_READ_ONLY === 'true' ? 'account A persisted read' : 'account A UI write and reload');
  await page.screenshot({ path: '/tmp/lilka-memory-noquota-e04-account-a.png' });
  await login('22222222-2222-4222-8222-222222222222');
  await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).not.toHaveValue('# Account A\nPrivate A E04');
  if (process.env.LILKA_MEMORY_UI_READ_ONLY !== 'true') await save('# Account B\nPrivate B E04');
  else await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toHaveValue('# Account B\nPrivate B E04');
  result.checks.push(
    process.env.LILKA_MEMORY_UI_READ_ONLY === 'true' ? 'account B persisted read without A' : 'account B does not expose A; B UI write and reload',
  );
  await login('11111111-1111-4111-8111-111111111111');
  await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toHaveValue('# Account A\nPrivate A E04');
  result.checks.push('switch back restores A without B');
  await page.goto(`http://localhost:5135/projects/${process.env.LILKA_MEMORY_UI_PROJECT_ID}/harness/resources/memories`);
  await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toBeVisible({ timeout: 30000 });
  if (process.env.LILKA_MEMORY_UI_READ_ONLY !== 'true') await save('# Project\nShared project E04');
  else await expect(page.getByRole('textbox', { name: 'Markdown memory content' })).toHaveValue('# Project\nShared project E04');
  result.checks.push(process.env.LILKA_MEMORY_UI_READ_ONLY === 'true' ? 'project persisted read' : 'project UI write and reload');
  await page.screenshot({ path: '/tmp/lilka-memory-noquota-e04-project.png' });
  fs.writeFileSync(process.env.LILKA_MEMORY_UI_REPORT ?? '/tmp/lilka-memory-noquota-e04-ui.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
