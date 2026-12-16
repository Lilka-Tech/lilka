#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const temporary = await mkdtemp(join(tmpdir(), 'lilka-wb-profile-auth-smoke-'));
let app;

function makeJwt(payload) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.synthetic_sig_123456`;
}

const cookieJwt = makeJwt({ sub: 'user-a-cookie', exp: Math.floor(Date.now() / 1000) + 3600 });
const lsJwt = makeJwt({ sub: 'user-a-ls', exp: Math.floor(Date.now() / 1000) + 3600 });
const headerJwt = makeJwt({ sub: 'user-a-bearer', exp: Math.floor(Date.now() / 1000) + 3600 });

const server = createServer((req, res) => {
  if (req.url === '/login') {
    res.setHeader('set-cookie', `auth_jwt=${cookieJwt}; Path=/; HttpOnly; Max-Age=3600; SameSite=Lax`);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`
      <title>Auth Fixture</title>
      <script>
        localStorage.setItem('session_state', JSON.stringify({ access_token: ${JSON.stringify(lsJwt)} }));
        console.warn('smoke-console-warning');
        fetch('/api/me', { headers: { Authorization: 'Bearer ' + ${JSON.stringify(headerJwt)} } }).catch(() => {});
      </script>
      <div id="status">authenticated</div>
    `);
    return;
  }
  if (req.url === '/api/me') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        cookieHeader: req.headers.cookie ?? '',
        authHeader: req.headers.authorization ?? '',
        userAgent: req.headers['user-agent'] ?? '',
      }),
    );
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<title>Blank</title>');
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

try {
  const entry = join(temporary, 'entry.ts');
  const bundle = join(temporary, 'bundle.cjs');
  await writeFile(
    entry,
    [
      `export * from '${root}/src/client/lilka/electron/work-browser-bridge';`,
      `export * from '${root}/src/client/lilka/electron/work-browser-profile-store';`,
      `export * from '${root}/src/client/lilka/electron/work-browser-session';`,
      `export * from '${root}/src/client/lilka/electron/work-browser-headless';`,
    ].join('\n'),
  );
  execFileSync('bun', ['build', '--target=node', '--format=cjs', '--external=electron', `--outfile=${bundle}`, entry], { cwd: root, stdio: 'pipe' });

  const mainFile = join(temporary, 'main.cjs');
  const dataDir = join(temporary, 'data');
  await writeFile(
    mainFile,
    `
    process.env.LILKA_DATA_DIR = ${JSON.stringify(dataDir)};
    const { app, BrowserWindow } = require('electron');
    const mod = require(${JSON.stringify(bundle)});
    app.setPath('userData', ${JSON.stringify(join(dataDir, 'electron'))});
    globalThis.__wb = mod;
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false });
      await win.loadURL('data:text/html,<title>Host</title>');
    });
    `,
  );

  app = await electron.launch({
    args: [mainFile],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', LILKA_DATA_DIR: dataDir },
  });
  await app.firstWindow();

  const report = await app.evaluate(
    async (_electron, { origin, dataDir }) => {
      const mod = globalThis.__wb;
      const host = { notifyRenderer: () => {}, supportsAutoBoot: true, recordAudit: true, profileBaseDir: dataDir };

      // 1. Navigate project-a with ZERO visible tabs (exercises headless auto-boot, no `no_tab` error!)
      const navA = await mod.executeWorkBrowserCommand(host, { command: 'navigate', projectId: 'project-a', url: `${origin}/login` });
      await new Promise((r) => setTimeout(r, 400));

      // 2. Read cookies including HttpOnly on project-a vs project-b (strict isolation!)
      const cookiesA = await mod.executeWorkBrowserCommand(host, { command: 'get_cookies', projectId: 'project-a', url: origin });
      const cookiesB = await mod.executeWorkBrowserCommand(host, { command: 'get_cookies', projectId: 'project-b', url: origin });

      // 3. Extract & decode JWTs across cookie + localStorage + Authorization network header
      const tokensA = await mod.executeWorkBrowserCommand(host, { command: 'extract_auth_tokens', projectId: 'project-a', url: origin });

      // 4. session_fetch sends HttpOnly cookie and Chrome-compatible User-Agent (stripped of Electron/)
      const fetchA = await mod.executeWorkBrowserCommand(host, { command: 'session_fetch', projectId: 'project-a', url: `${origin}/api/me` });
      const fetchB = await mod.executeWorkBrowserCommand(host, { command: 'session_fetch', projectId: 'project-b', url: `${origin}/api/me` });

      // 5. Evaluate JS and read console logs & audit log
      const evalA = await mod.executeWorkBrowserCommand(host, {
        command: 'evaluate',
        projectId: 'project-a',
        expression: 'document.getElementById("status").textContent',
      });
      const consoleA = await mod.executeWorkBrowserCommand(host, { command: 'console_logs', projectId: 'project-a' });
      const auditA = mod.listWorkBrowserAuditEntries('project-a', 50, dataDir);

      // 6. Delete profile cleans up cookies & files
      const delA = await mod.executeWorkBrowserCommand(host, { command: 'delete_profile', projectId: 'project-a' });
      const cookiesAAfterDelete = await mod.executeWorkBrowserCommand(host, { command: 'get_cookies', projectId: 'project-a', url: origin });

      mod.closeAllHeadlessWorkBrowsers();
      return { navA, cookiesA, cookiesB, tokensA, fetchA, fetchB, evalA, consoleA, auditA, delA, cookiesAAfterDelete };
    },
    { origin, dataDir },
  );

  assert.equal(report.navA.ok, true, 'auto-boot navigate must succeed without no_tab');
  assert.equal(report.cookiesA.ok, true);
  assert.equal(
    report.cookiesA.data.cookies.some((c) => c.name === 'auth_jwt' && c.httpOnly === true),
    true,
  );
  assert.equal(report.cookiesB.data.cookies.length, 0, 'project-b must not see project-a cookies');

  const subs = new Set(report.tokensA.data.tokens.map((t) => t.jwtPayload?.sub).filter(Boolean));
  assert.equal(subs.has('user-a-cookie'), true, 'should decode JWT from HttpOnly cookie');
  assert.equal(subs.has('user-a-ls'), true, 'should decode JWT from nested localStorage JSON');
  assert.equal(subs.has('user-a-bearer'), true, 'should decode JWT from Authorization Bearer network header');

  assert.equal(report.fetchA.ok, true);
  assert.equal(report.fetchA.data.json.cookieHeader.includes('auth_jwt='), true, 'session_fetch must send project-a HttpOnly cookie');
  assert.equal(report.fetchA.data.json.userAgent.includes('Electron/'), false, 'default UA must strip Electron/ token');
  assert.equal(report.fetchB.data.json.cookieHeader, '', 'project-b session_fetch must NOT carry project-a cookies');

  assert.equal(report.evalA.ok, true);
  assert.equal(report.evalA.data.value, 'authenticated');
  assert.equal(
    report.consoleA.data.logs.some((l) => l.message.includes('smoke-console-warning')),
    true,
  );
  assert.equal(report.auditA.length >= 6, true);
  assert.equal(JSON.stringify(report.auditA).includes(cookieJwt), false, 'audit log must never persist raw JWTs');

  assert.equal(report.delA.ok, true);
  assert.equal(report.cookiesAAfterDelete.data.cookies.length, 0);

  console.log(
    JSON.stringify({
      status: 'PASS',
      autoBootWithoutNoTab: true,
      strictProjectIsolation: true,
      httpOnlyCookieReadAndSessionFetch: true,
      jwtDecodedFromCookieLocalStorageAndNetworkHeader: true,
      chromeCompatibleUserAgent: true,
      auditLogSanitized: true,
      profileCleanupVerified: true,
    }),
  );
} finally {
  await app?.close();
  await new Promise((done) => server.close(done));
  await rm(temporary, { recursive: true, force: true });
}
