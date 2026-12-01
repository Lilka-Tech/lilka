/** AuthContext→real sidecar→real API/JWT/PostgreSQL. No route interception or manual session synchronization. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createTRPCClient, httpLink } from '@trpc/client';

let fixture = JSON.parse(await readFile(process.env.LILKA_RELOAD_SESSION_FILE, 'utf8'));
assert.equal(fixture.apiOrigin, 'http://127.0.0.1:59401');
const temp = await mkdtemp(path.join(tmpdir(), 'lilka-auth-reload-'));
const out = path.resolve('output/desktop-pending-resolution-20261017/auth-reload');
await mkdir(out, { recursive: true });
const port = await new Promise((resolve) => {
  const socket = createServer();
  socket.listen(0, '127.0.0.1', () => {
    const p = socket.address().port;
    socket.close(() => resolve(p));
  });
});
const app = spawn(path.resolve('dist-electron-out/mac-arm64/Lilka.app/Contents/MacOS/Lilka'), [], {
  detached: true,
  stdio: 'ignore',
  env: { ...process.env, LILKA_DATA_DIR: temp, LILKA_PERFORMANCE_SMOKE_CDP_PORT: String(port), LILKA_PLATFORM_API_URL: fixture.apiOrigin },
});
let browser, page;
let ready = false,
  failed = false;
const observed = [];
const refreshStatuses = [];
const setAvailability = async (available) => {
  const response = await fetch(`${fixture.apiOrigin}/__qa/session-availability`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-qa-control': fixture.controlToken },
    body: JSON.stringify({ available }),
  });
  assert.equal(response.status, 200);
};
try {
  const renewal = await fetch(`${fixture.apiOrigin}/__qa/renew-session`, { method: 'POST', headers: { 'x-qa-control': fixture.controlToken } });
  assert.equal(renewal.status, 200);
  fixture = await renewal.json();
  await setAvailability(true);
  const deadline = Date.now() + 90000;
  while (!browser && Date.now() < deadline) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  assert(browser, 'Electron startup failed');
  while (!page && Date.now() < deadline) {
    page = browser.contexts()[0]?.pages()[0];
    if (!page) await new Promise((r) => setTimeout(r, 100));
  }
  assert(page);
  page.on('response', async (response) => {
    if (response.url().includes('authRouter.refreshSession')) refreshStatuses.push(response.status());
    if (!response.url().includes('remoteSessionRouter.syncSession')) return;
    const data = await response.json().catch(() => null);
    const rows = Array.isArray(data) ? data : [data];
    for (const row of rows) {
      if (row?.result?.data?.ready === true) {
        ready = true;
        observed.push({ ready: true });
      }
      if (row?.error) {
        failed = true;
        observed.push({ failed: true, status: response.status() });
      }
    }
  });
  await page.waitForFunction(() => !!window.electronAPI?.localServerUrl);
  const bootstrap = await page.evaluate(() => ({ sidecar: window.electronAPI.localServerUrl, platform: window.electronAPI.platformApiOrigin }));
  assert.equal(bootstrap.platform, fixture.apiOrigin);
  const client = createTRPCClient({ links: [httpLink({ url: `${bootstrap.sidecar}/trpc` })] });
  const claims = JSON.parse(Buffer.from(fixture.accessToken.split('.')[1], 'base64url').toString());
  await page.evaluate(
    ({ token, refreshToken, tenant, sub }) => {
      localStorage.setItem('lilka:active-tenant-id', tenant);
      localStorage.setItem(
        'lilka:api-auth-session',
        JSON.stringify({
          accessToken: token,
          refreshToken,
          accessTokenExpiresAt: Date.now() + 3600000,
          refreshTokenExpiresAt: Date.now() + 3600000,
          user: { sub, name: 'Synthetic reload QA', email: 'reload@example.invalid', picture: null },
        }),
      );
    },
    { token: fixture.accessToken, refreshToken: fixture.refreshToken, tenant: fixture.tenantId, sub: claims.sub },
  );
  const waitReady = async () => {
    const until = Date.now() + 30000;
    while (!ready && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    assert(ready, 'Automatic authenticated session synchronization failed');
    assert.equal((await client.userSettingsRouter.queryUserSettings.query()).activeAccountId, fixture.userId);
  };
  const cycles = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    ready = false;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReady();
    cycles.push({ cycle: cycle + 1, ready: true });
  }
  const workspace = path.join(temp, 'workspace');
  await mkdir(workspace);
  const project = await client.projectRouter.createProject.mutate({ name: 'Reload QA isolated project', localFolderPath: workspace });
  assert.equal(project.ownerId, fixture.userId);
  await page.evaluate((id) => (location.hash = `#/projects/${id}/harness/resources/triggers`), project.id);
  await page.getByText('Cloud execution and webhooks', { exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Remote administration connected' }).waitFor();
  await page.screenshot({ path: path.join(out, 'connected-after-reloads.png') });
  await setAvailability(false);
  ready = false;
  failed = false;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const until = Date.now() + 30000;
  while (!failed && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  assert(failed, 'Outage was not observed');
  assert.equal(ready, false);
  await setAvailability(true);
  await page.getByText('Cloud execution and webhooks', { exact: true }).click();
  await page.getByRole('button', { name: 'Connect / retry', exact: true }).click();
  await waitReady();
  await page.getByRole('status').filter({ hasText: 'Remote administration connected' }).waitFor();
  // Expire only the renderer hint; refresh must use the real PostgreSQL session.
  await setAvailability(false);
  ready = false;
  refreshStatuses.length = 0;
  await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('lilka:api-auth-session'));
    stored.accessTokenExpiresAt = Date.now() - 60_000;
    localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!localStorage.getItem('lilka:api-auth-session'));
  const refreshDeadline = Date.now() + 30_000;
  while (!refreshStatuses.includes(503) && Date.now() < refreshDeadline) await new Promise((r) => setTimeout(r, 100));
  assert(refreshStatuses.includes(503), 'Expired access did not attempt real refresh during API outage');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(ready, false);
  const preserved = await page.evaluate(() => JSON.parse(localStorage.getItem('lilka:api-auth-session')));
  assert(preserved.refreshToken === fixture.refreshToken, 'Transient refresh failure must preserve the renewable credential');
  assert.equal(preserved.user.sub, claims.sub);
  const outageSettings = await client.userSettingsRouter.queryUserSettings.query();
  assert.equal(outageSettings.activeAccountId, null);
  await setAvailability(true);
  await page.getByText('Cloud execution and webhooks', { exact: true }).click();
  await page.getByRole('button', { name: 'Connect / retry', exact: true }).click();
  await waitReady();
  assert(refreshStatuses.includes(200), 'Retry did not perform a real refresh');
  const refreshed = await page.evaluate(() => JSON.parse(localStorage.getItem('lilka:api-auth-session')));
  assert(refreshed.refreshToken !== fixture.refreshToken, 'Real refresh must rotate the persisted credential');
  const sessionState = await fetch(`${fixture.apiOrigin}/__qa/session-state`, { headers: { 'x-qa-control': fixture.controlToken } }).then((r) => r.json());
  assert.equal(sessionState.active, 1);
  assert(sessionState.total >= 2);
  const revocation = await fetch(`${fixture.apiOrigin}/__qa/revoke-session`, { method: 'POST', headers: { 'x-qa-control': fixture.controlToken } });
  assert.equal(revocation.status, 200);
  await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('lilka:api-auth-session'));
    stored.accessTokenExpiresAt = Date.now() - 60_000;
    localStorage.setItem('lilka:api-auth-session', JSON.stringify(stored));
  });
  ready = false;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => localStorage.getItem('lilka:api-auth-session') === null, { timeout: 30_000 });
  const revokeDeadline = Date.now() + 30_000;
  while ((await client.userSettingsRouter.queryUserSettings.query()).activeAccountId !== null && Date.now() < revokeDeadline)
    await new Promise((r) => setTimeout(r, 100));
  assert.equal((await client.userSettingsRouter.queryUserSettings.query()).activeAccountId, null);
  assert(refreshStatuses.includes(401), 'Revoked refresh did not fail with real API 401');
  assert.equal(ready, false);
  const remainingProject = await client.projectRouter.queryProjectById.query({ id: project.id });
  assert.equal(remainingProject.id, project.id, 'Local project must remain available after remote logout');
  const result = {
    pass: true,
    realApiJwtPostgres: true,
    routeInterception: false,
    manualSessionSync: false,
    platformOriginShared: true,
    cycles,
    outageObserved: true,
    retryRecovered: true,
    expiredRefresh503Preserved: true,
    realRefreshRotated: true,
    revokedRefresh401Cleared: true,
    localProjectPreserved: true,
    refreshStatuses,
    observed,
  };
  await writeFile(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
  await writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error), observed }, null, 2));
  throw error;
} finally {
  await setAvailability(true).catch(() => {});
  await browser?.close().catch(() => {});
  try {
    process.kill(-app.pid, 'SIGTERM');
  } catch {}
  await rm(temp, { recursive: true, force: true });
}
