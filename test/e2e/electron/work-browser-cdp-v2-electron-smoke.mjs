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
const temporary = await mkdtemp(join(tmpdir(), 'lilka-wb-cdp-v2-smoke-'));
let app;

const server = createServer((req, res) => {
  if (req.url === '/api/data') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, secretPayload: 'captured-body-42' }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html>
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>CDP V2 Smoke</title>
        <style>
          body { font-family: sans-serif; padding: 20px; background: #fff; color: #111; }
          #box { width: 120px; height: 60px; background: #2563eb; color: #fff; display: flex; align-items: center; justify-content: center; }
          #box.changed { background: #dc2626; }
        </style>
      </head>
      <body>
        <h1>Work Browser V2</h1>
        <label for="name">Full Name</label>
        <input id="name" placeholder="Jane Doe" />
        <label><input id="agree" type="checkbox" /> Accept terms</label>
        <select id="plan"><option value="free">Free</option><option value="pro">Pro</option></select>
        <button id="trusted-btn" data-testid="trusted-btn">Run Action</button>
        <button id="prompt-btn">Ask Confirm</button>
        <button id="fetch-btn">Fetch Data</button>
        <div id="box">Original</div>
        <div id="log"></div>
        <script>
          window.__events = { clickTrusted: false, keyTrusted: false, promptAnswer: null };
          document.getElementById('trusted-btn').addEventListener('click', (e) => {
            window.__events.clickTrusted = e.isTrusted;
            const box = document.getElementById('box');
            box.classList.add('changed');
            box.textContent = 'Updated: ' + document.getElementById('name').value;
          });
          document.getElementById('name').addEventListener('keydown', (e) => {
            if (e.isTrusted) window.__events.keyTrusted = true;
          });
          document.getElementById('prompt-btn').addEventListener('click', () => {
            window.__events.promptAnswer = window.confirm('Proceed with CDP?');
          });
          document.getElementById('fetch-btn').addEventListener('click', () => {
            fetch('/api/data').then((r) => r.json()).then((d) => {
              document.getElementById('log').textContent = d.secretPayload;
            });
          });
        </script>
      </body>
    </html>`);
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

try {
  const entry = join(temporary, 'entry.ts');
  const bundle = join(temporary, 'bundle.cjs');
  await writeFile(
    entry,
    [`export * from '${root}/src/client/lilka/electron/work-browser-bridge';`, `export * from '${root}/src/client/lilka/electron/work-browser-headless';`].join(
      '\n',
    ),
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
  // Prevent Playwright's default dialog auto-dismiss from racing our own CDP dialog handler.
  app.on('window', (page) => {
    page.on('dialog', () => {});
  });
  await app.firstWindow();

  const report = await app.evaluate(
    async (_electron, { origin, dataDir }) => {
      const mod = globalThis.__wb;
      const host = { notifyRenderer: () => {}, supportsAutoBoot: true, recordAudit: true, profileBaseDir: dataDir };
      const projectId = 'cdp-v2-smoke';

      const nav = await mod.executeWorkBrowserCommand(host, {
        command: 'navigate',
        projectId,
        url: origin,
        waitUntil: 'load',
      });

      const snap = await mod.executeWorkBrowserCommand(host, {
        command: 'snapshot',
        projectId,
        interactive: true,
        mode: 'aria',
      });

      const htmlMd = await mod.executeWorkBrowserCommand(host, {
        command: 'get_html',
        projectId,
        format: 'markdown',
      });

      const shotBefore = await mod.executeWorkBrowserCommand(host, {
        command: 'screenshot',
        projectId,
        annotate: true,
        format: 'png',
      });

      // Trusted CDP fill + check + select + click
      const fillRes = await mod.executeWorkBrowserCommand(host, {
        command: 'type',
        projectId,
        target: { label: 'Full Name' },
        text: 'Ada Lovelace',
        sequential: true,
        delayMs: 1,
      });
      const checkRes = await mod.executeWorkBrowserCommand(host, {
        command: 'check',
        projectId,
        selector: '#agree',
        checked: true,
      });
      const selectRes = await mod.executeWorkBrowserCommand(host, {
        command: 'select_option',
        projectId,
        selector: '#plan',
        value: 'pro',
      });
      const clickRes = await mod.executeWorkBrowserCommand(host, {
        command: 'click',
        projectId,
        target: { testId: 'trusted-btn' },
      });

      const eventsState = await mod.executeWorkBrowserCommand(host, {
        command: 'evaluate',
        projectId,
        expression:
          '({ events: window.__events, box: document.getElementById("box").textContent, agree: document.getElementById("agree").checked, plan: document.getElementById("plan").value })',
      });

      // Visual diff against baseline screenshotId
      const diffRes = await mod.executeWorkBrowserCommand(host, {
        command: 'screenshot_diff',
        projectId,
        baselineId: shotBefore.data.screenshotId,
      });

      // Dialog auto-handling via CDP
      await mod.executeWorkBrowserCommand(host, {
        command: 'dialog',
        projectId,
        action: 'accept',
        next: true,
      });
      await mod.executeWorkBrowserCommand(host, {
        command: 'click',
        projectId,
        selector: '#prompt-btn',
      });
      await new Promise((r) => setTimeout(r, 150));
      const promptCheck = await mod.executeWorkBrowserCommand(host, {
        command: 'evaluate',
        projectId,
        expression: 'window.__events.promptAnswer',
      });

      // Active CDP network capture + response body
      await mod.executeWorkBrowserCommand(host, {
        command: 'network_capture',
        projectId,
        action: 'start',
        urlPattern: '/api/data',
      });
      await mod.executeWorkBrowserCommand(host, {
        command: 'click',
        projectId,
        selector: '#fetch-btn',
      });
      await mod.executeWorkBrowserCommand(host, {
        command: 'wait_for',
        projectId,
        text: 'captured-body-42',
        timeoutMs: 5000,
      });
      const netStatus = await mod.executeWorkBrowserCommand(host, {
        command: 'network_capture',
        projectId,
        action: 'status',
      });
      const reqId = netStatus.data?.requests?.[0]?.requestId;
      const netBody = reqId
        ? await mod.executeWorkBrowserCommand(host, {
            command: 'network_capture',
            projectId,
            action: 'get_body',
            requestId: reqId,
          })
        : null;

      // Emulation (mobile + dark mode)
      const emu = await mod.executeWorkBrowserCommand(host, {
        command: 'emulate',
        projectId,
        preset: 'mobile_iphone',
        colorScheme: 'dark',
      });
      const emuCheck = await mod.executeWorkBrowserCommand(host, {
        command: 'evaluate',
        projectId,
        expression: '({ width: window.innerWidth, dark: window.matchMedia("(prefers-color-scheme: dark)").matches })',
      });

      // PDF print
      const pdfRes = await mod.executeWorkBrowserCommand(host, {
        command: 'print_pdf',
        projectId,
      });

      await mod.executeWorkBrowserCommand(host, { command: 'delete_profile', projectId });
      mod.closeAllHeadlessWorkBrowsers();

      return { nav, snap, htmlMd, shotBefore, fillRes, checkRes, selectRes, clickRes, eventsState, diffRes, promptCheck, netBody, emu, emuCheck, pdfRes };
    },
    { origin, dataDir },
  );

  assert.equal(report.nav.ok, true);
  assert.equal(report.snap.ok, true);
  assert.equal(report.snap.data.mode, 'aria');
  assert.ok(report.snap.data.tree.includes('[ref=e1]'));
  assert.equal(report.htmlMd.ok, true);
  assert.ok(report.htmlMd.data.content.includes('# Work Browser V2'));
  assert.equal(report.shotBefore.ok, true);
  assert.ok(report.shotBefore.data.dataUrl.startsWith('data:image/png;base64,'));
  assert.ok(Array.isArray(report.shotBefore.data.refs) && report.shotBefore.data.refs.length > 0);
  assert.equal(report.fillRes.ok, true);
  assert.equal(report.checkRes.ok, true);
  assert.equal(report.selectRes.ok, true);
  assert.equal(report.clickRes.ok, true);
  assert.equal(report.clickRes.data.trusted, true);
  assert.equal(report.eventsState.data.value.events.clickTrusted, true);
  assert.equal(report.eventsState.data.value.events.keyTrusted, true);
  assert.equal(report.eventsState.data.value.box, 'Updated: Ada Lovelace');
  assert.equal(report.eventsState.data.value.agree, true);
  assert.equal(report.eventsState.data.value.plan, 'pro');
  assert.equal(report.diffRes.ok, true);
  assert.ok(report.diffRes.data.changedPixels > 0, 'Expected screenshot_diff to detect UI color/text change');
  assert.equal(report.promptCheck.data.value, true);
  assert.equal(report.netBody?.ok, true);
  assert.equal(report.netBody?.data?.json?.secretPayload, 'captured-body-42');
  assert.equal(report.emu.ok, true);
  assert.equal(report.emuCheck.data.value.width, 390);
  assert.equal(report.emuCheck.data.value.dark, true);
  assert.equal(report.pdfRes.ok, true);
  assert.ok(report.pdfRes.data.byteLength > 500);
  assert.ok(Buffer.from(report.pdfRes.data.base64, 'base64').subarray(0, 5).toString('utf8') === '%PDF-');

  console.log(
    JSON.stringify({
      status: 'PASS',
      cdpAriaSnapshotShortRefs: true,
      trustedClickAndTyping: true,
      annotatedScreenshotAndVisualDiff: report.diffRes.data.changedPercent,
      dialogAutoHandled: true,
      networkBodyCaptured: true,
      mobileDarkEmulation: report.emuCheck.data.value,
      pdfBytes: report.pdfRes.data.byteLength,
    }),
  );
} finally {
  if (app) await app.close().catch(() => {});
  server.close();
  await rm(temporary, { recursive: true, force: true }).catch(() => {});
}
