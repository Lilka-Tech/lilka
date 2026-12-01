#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = await mkdtemp(join(tmpdir(), 'lilka-cookie-partitions-'));
let app;
const server = createServer((request, response) => {
  if (request.url === '/set') response.setHeader('set-cookie', 'qa_cookie_a=synthetic-a; Path=/; Max-Age=3600; SameSite=Lax');
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<title>Synthetic cookie fixture</title><p>Local QA only</p>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
try {
  const entry = join(temporary, 'entry.ts'),
    bundle = join(temporary, 'partition.cjs');
  await writeFile(entry, `export * from '${root}/src/client/lilka/features/projects/views/browser/workBrowserPartition';`);
  execFileSync('bun', ['build', '--target=node', '--format=cjs', `--outfile=${bundle}`, entry], { cwd: root, stdio: 'pipe' });
  const main = join(temporary, 'main.cjs');
  await writeFile(
    main,
    `const {app,BrowserWindow}=require('electron');const {getWorkBrowserPartition}=require(${JSON.stringify(bundle)});app.setPath('userData',${JSON.stringify(join(temporary, 'profile'))});app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,webPreferences:{webviewTag:true}});await win.loadURL('data:text/html,'+encodeURIComponent('<webview id="a" partition="'+getWorkBrowserPartition('qa-a')+'" src="'+${JSON.stringify(origin)}+'/'+(process.env.QA_COOKIE_RESTART==='1'?'check':'set')+'"></webview><webview id="b" partition="'+getWorkBrowserPartition('qa-b')+'" src="'+${JSON.stringify(origin)}+'/check"></webview>'));});`,
  );
  const launch = (restart) => electron.launch({ args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: '', QA_COOKIE_RESTART: restart ? '1' : '0' } });
  const inspect = async () => {
    const page = await app.firstWindow();
    await page.waitForFunction(() => {
      try {
        return document.querySelector('#a')?.getWebContentsId() > 0 && document.querySelector('#b')?.getWebContentsId() > 0;
      } catch {
        return false;
      }
    });
    const ids = await page.evaluate(() => ({ a: document.querySelector('#a').getWebContentsId(), b: document.querySelector('#b').getWebContentsId() }));
    return app.evaluate(
      async ({ webContents }, { ids, origin }) => {
        const a = webContents.fromId(ids.a),
          b = webContents.fromId(ids.b);
        while (a.isLoading() || b.isLoading()) await new Promise((done) => setTimeout(done, 20));
        await a.session.cookies.flushStore();
        await b.session.cookies.flushStore();
        return { a: await a.session.cookies.get({ url: origin }), b: await b.session.cookies.get({ url: origin }) };
      },
      { ids, origin },
    );
  };
  app = await launch(false);
  const before = await inspect();
  assert.equal(before.a.find((cookie) => cookie.name === 'qa_cookie_a')?.value, 'synthetic-a');
  assert.equal(before.b.length, 0);
  await app.close();
  app = await launch(true);
  const after = await inspect();
  assert.equal(after.a.find((cookie) => cookie.name === 'qa_cookie_a')?.value, 'synthetic-a');
  assert.equal(after.b.length, 0);
  const proof = {
    status: 'PASS',
    realElectronPartitions: true,
    productPartitionHelper: true,
    persistedAcrossRestart: true,
    sameOriginDifferentProjectIsolated: true,
    personalProfileTouched: false,
    syntheticOnly: true,
  };
  await writeFile(join(root, 'docs/sdd/evidence/desktop-real-ux-audit-20261017/work-browser-cookie-native-proof.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof));
} finally {
  await app?.close();
  await new Promise((done) => server.close(done));
  await rm(temporary, { recursive: true, force: true });
}
