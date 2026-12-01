#!/usr/bin/env node
/** Run against an existing local Vite server: node test/scripts/work-browser-electron-smoke.mjs [url]. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const viteUrl = process.argv[2] ?? 'http://localhost:5173';
assert.match(viteUrl, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/);
const outputDir = join(root, 'output/playwright');
await mkdir(outputDir, { recursive: true });
const runDir = await mkdtemp(join(tmpdir(), 'work-browser-electron-'));
const hostHtml = `<!doctype html><html><body><div id="smoke" style="height:600px;display:flex"></div>
<script type="module">
import RefreshRuntime from '${viteUrl}/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
window.__vite_plugin_react_preamble_installed__=true;
await import('${viteUrl}/@fs${root}/test/scripts/fixtures/work-browser-electron-mount.ts');
</script></body></html>`;
const fixture = createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(
    request.url === '/host'
      ? hostHtml
      : request.url === '/second'
        ? `<title>Second fixture</title><h1>Second page</h1>
<form onsubmit="event.preventDefault();document.body.dataset.submits=String(Number(document.body.dataset.submits||0)+1)"><input aria-label="QA text"><button>Submit QA</button></form>
<input aria-label="QA locked" readonly value="locked"><div contenteditable="true" aria-label="QA edit">initial</div>`
        : '<title>Browser local fixture</title><h1>Browser local fixture</h1>',
  );
});
await new Promise((resolveListen) => fixture.listen(0, '127.0.0.1', resolveListen));
const fixtureUrl = `http://127.0.0.1:${fixture.address().port}`;
let desktop;
try {
  const registryEntry = join(runDir, 'registry.ts');
  const registryBundle = join(runDir, 'registry.cjs');
  await writeFile(
    registryEntry,
    `
export * from '${root}/src/client/lilka/electron/work-browser-tab-registry';
export * from '${root}/src/client/lilka/electron/work-browser-session';
export * from '${root}/src/client/lilka/electron/work-browser-bridge';
`,
  );
  execFileSync('bun', ['build', '--target=node', '--format=cjs', '--external', 'electron', `--outfile=${registryBundle}`, registryEntry], {
    cwd: root,
    stdio: 'pipe',
  });
  const preloadFile = join(runDir, 'preload.cjs');
  await writeFile(
    preloadFile,
    `const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
 registerWorkBrowserTab: payload=>ipcRenderer.invoke('register',payload),
 updateWorkBrowserTab: payload=>ipcRenderer.invoke('update',payload),
 unregisterWorkBrowserTab: payload=>ipcRenderer.invoke('unregister',payload),
 smokeList: ()=>ipcRenderer.invoke('list'),
 smokeProbe: ()=>ipcRenderer.invoke('probe'),
 smokeCommand: payload=>ipcRenderer.invoke('command',payload)
});`,
  );
  const mainFile = join(runDir, 'main.cjs');
  await writeFile(
    mainFile,
    `const { app, BrowserWindow, ipcMain, session } = require('electron');
const registry = require(${JSON.stringify(registryBundle)});
ipcMain.handle('probe',async()=>{
 const contents=registry.resolveWorkBrowserWebContents('electron-smoke','smoke');
 if(!contents) throw new Error('Real registry rejected the project session');
 registry.registerWorkBrowserTab({...registry.listWorkBrowserTabs('electron-smoke')[0],projectId:'other-project'});
 if(registry.resolveWorkBrowserWebContents('other-project','smoke')!==null) throw new Error('Cross-project session accepted');
 return registry.executeWorkBrowserCommand({notifyRenderer:()=>{}},{command:'snapshot',projectId:'electron-smoke',tabId:'smoke'});
});
ipcMain.handle('command', (_event,payload)=>registry.executeWorkBrowserCommand({notifyRenderer:()=>{}},{...payload,projectId:'electron-smoke',tabId:'smoke'}));
ipcMain.handle('register', (_event,payload)=>{globalThis.smokeRegistration=payload;registry.registerWorkBrowserTab(payload);return {ok:true};});
ipcMain.handle('update', (_event,payload)=>registry.updateWorkBrowserTabMeta(payload.projectId,payload.tabId,payload));
ipcMain.handle('unregister', (_event,payload)=>{registry.unregisterWorkBrowserTab(payload.projectId,payload.tabId)});
ipcMain.handle('list', ()=>registry.listWorkBrowserTabs('electron-smoke'));
app.setPath('userData', ${JSON.stringify(join(runDir, 'profile'))});
let win;
app.whenReady().then(async () => {
  win = new BrowserWindow({width:900,height:720,show:false,webPreferences:{webviewTag:true,contextIsolation:true,preload:${JSON.stringify(preloadFile)}}});
  win.webContents.on('will-attach-webview',(_event,preferences,params)=>registry.rememberWorkBrowserSession(session.fromPartition(preferences.partition ?? params.partition), preferences.partition ?? params.partition));
  await win.loadURL(${JSON.stringify(`${fixtureUrl}/host`)});
});`,
  );
  desktop = await electron.launch({
    args: [mainFile],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '' },
  });
  const page = await desktop.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForFunction(() => typeof window.electronAPI?.smokeList === 'function');
  const registration = await page.evaluate(async () => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const tab = (await window.electronAPI.smokeList())[0];
      if (tab) return tab;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Guest did not register via IPC');
  });
  assert.equal(registration.projectId, 'electron-smoke');
  assert.ok(registration.webContentsId > 0);
  const initial = await desktop.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((contents) => contents.getType() === 'webview');
    return {
      url: guest.getURL(),
      text: await guest.executeJavaScript('document.body.innerText'),
    };
  });
  assert.equal(initial.url, `${fixtureUrl}/first`);
  assert.match(initial.text, /Browser local fixture/);
  // Native keyboard focus requires a visible Electron window. Dispatch native DOM
  // input events so this smoke can remain hidden while exercising React navigation.
  await page.evaluate((nextUrl) => {
    const input = document.querySelector('[data-work-surface="browser"] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, nextUrl);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, `${fixtureUrl}/second`);
  await page.evaluate(() =>
    document.querySelector('[data-work-surface="browser"] input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  );
  await page.waitForFunction(() => document.querySelector('webview')?.getURL?.().endsWith('/second'));
  const navigated = await desktop.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((contents) => contents.getType() === 'webview');
    return {
      url: guest.getURL(),
      text: await guest.executeJavaScript('document.body.innerText'),
    };
  });
  assert.match(navigated.text, /Second page/);
  const bridge = await page.evaluate(() => window.electronAPI.smokeProbe());
  assert.equal(bridge.ok, true);
  assert.match(JSON.stringify(bridge.data), /Second page/);
  const nativeRefs = await page.evaluate(async () => {
    const command = (payload) => window.electronAPI.smokeCommand(payload);
    const old = await command({ command: 'snapshot' });
    const fresh = await command({ command: 'snapshot' });
    const ref = (snapshot, label) =>
      snapshot.data.tree
        .split('\n')
        .find((line) => line.includes(label))
        ?.trim()
        .split(' ')[0];
    const stale = await command({ command: 'type', ref: ref(old, 'QA text'), text: 'stale' });
    const typed = await command({ command: 'type', ref: ref(fresh, 'QA text'), text: 'ação 日本語', submit: true });
    const locked = await command({ command: 'type', ref: ref(fresh, 'QA locked'), text: 'overwrite' });
    const editable = await command({ command: 'type', ref: ref(fresh, 'QA edit'), text: 'edição 日本語' });
    const body = await command({ command: 'type', ref: fresh.data.refs[0], text: 'overwrite body' });
    return { stale, typed, locked, editable, body };
  });
  assert.equal(nativeRefs.stale.ok, false);
  assert.equal(nativeRefs.stale.code, 'stale_ref');
  assert.equal(nativeRefs.typed.ok, true);
  assert.equal(nativeRefs.locked.ok, false);
  assert.equal(nativeRefs.locked.code, 'target_not_editable');
  assert.equal(nativeRefs.editable.ok, true);
  assert.equal(nativeRefs.body.ok, false);
  assert.equal(nativeRefs.body.code, 'target_not_editable');
  const nativeDom = await desktop.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((contents) => contents.getType() === 'webview');
    return guest.executeJavaScript(
      `({text:document.querySelector('input').value,locked:document.querySelector('[readonly]').value,editable:document.querySelector('[contenteditable]').textContent,submits:document.body.dataset.submits})`,
    );
  });
  assert.deepEqual(nativeDom, { text: 'ação 日本語', locked: 'locked', editable: 'edição 日本語', submits: '1' });
  const canvas = await page.locator('webview').evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.equal(canvas, 'rgb(255, 255, 255)');
  await page.screenshot({ path: join(outputDir, 'work-browser-no-css.png') });
  const authoredDark = await desktop.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((contents) => contents.getType() === 'webview');
    return guest.executeJavaScript(
      `document.body.style.backgroundColor='rgb(12, 13, 14)';document.body.style.color='rgb(240, 240, 240)';({background:getComputedStyle(document.body).backgroundColor,color:getComputedStyle(document.body).color})`,
    );
  });
  assert.deepEqual(authoredDark, { background: 'rgb(12, 13, 14)', color: 'rgb(240, 240, 240)' });
  await page.screenshot({ path: join(outputDir, 'work-browser-authored-dark.png') });

  const favorites = await page.evaluate(async () => {
    const favoriteButton = document.querySelector('button[aria-label="Favorites"]');
    favoriteButton.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const menu = document.querySelector('.lk-work-browser-favorites-dropdown');
    if (menu.querySelector('input,form')) throw new Error('Favorites still shows forms');
    const actions = [...menu.querySelectorAll('button')];
    if (actions.length !== 2) throw new Error('Favorites should have exactly two actions before adding bookmarks');
    actions[0].click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    favoriteButton.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.querySelector('.lk-work-browser-favorites-dropdown').querySelectorAll('button')[1].click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return JSON.parse(localStorage.getItem('lilka:work-browser:project:electron-smoke'));
  });
  assert.equal(favorites.homeUrl, `${fixtureUrl}/second`);
  assert.equal(favorites.roots.length, 1);
  assert.equal(favorites.roots[0].title, 'Second fixture');
  await page.evaluate((firstUrl) => {
    const input = document.querySelector('[data-work-surface="browser"] input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, firstUrl);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, `${fixtureUrl}/first`);
  await page.evaluate(() =>
    document.querySelector('[data-work-surface="browser"] input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
  );
  await page.waitForFunction(() => document.querySelector('webview')?.getURL?.().endsWith('/first'));
  await page.evaluate(() => document.querySelector('button[aria-label="Start page"]').click());
  await page.waitForFunction(() => document.querySelector('webview')?.getURL?.().endsWith('/second'));
  await page.evaluate(() => document.querySelector('button[aria-label="Favorites"]').click());
  assert.deepEqual(errors, []);
  await page.screenshot({
    path: join(outputDir, 'work-browser-electron-smoke.png'),
  });
  await page.locator('.lk-work-browser-favorites-dropdown').screenshot({
    path: join(outputDir, 'work-browser-favorites-menu.png'),
  });
  const evidence = {
    registration,
    initial,
    navigated,
    bridge,
    nativeRefs,
    nativeDom,
    canvas,
    authoredDark,
    favorites,
    errors,
  };
  await writeFile(join(outputDir, 'work-browser-electron-smoke.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence));
} finally {
  await desktop?.close();
  await new Promise((resolveClose) => fixture.close(resolveClose));
  await rm(runDir, { recursive: true, force: true });
}
