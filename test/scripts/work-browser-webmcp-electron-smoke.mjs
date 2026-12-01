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
const runDir = await mkdtemp(join(tmpdir(), 'lilka-webmcp-native-'));
const server = createServer((_req, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<title>QA WebMCP</title><input aria-label="QA fallback" value="ready">');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}`;
let desktop;
try {
  const entry = join(runDir, 'entry.ts');
  const bundle = join(runDir, 'bundle.cjs');
  await writeFile(
    entry,
    `export * from '${root}/src/client/lilka/electron/work-browser-webmcp';\nexport * from '${root}/src/client/lilka/electron/work-browser-tab-registry';\nexport * from '${root}/src/client/lilka/electron/work-browser-session';\nexport * from '${root}/src/client/lilka/electron/work-browser-bridge';`,
  );
  execFileSync('bun', ['build', '--target=node', '--format=cjs', '--external', 'electron', `--outfile=${bundle}`, entry], { cwd: root, stdio: 'pipe' });
  const preload = join(runDir, 'preload.cjs');
  await writeFile(
    preload,
    `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('electronAPI',{getWorkBrowserWebMcpStatus:()=>ipcRenderer.invoke('work-browser-webmcp-status'),setWorkBrowserWebMcpEnabled:value=>ipcRenderer.invoke('work-browser-webmcp-preference',value)});`,
  );
  const main = join(runDir, 'main.cjs');
  await writeFile(
    main,
    `const {app,BrowserWindow,session}=require('electron');globalThis.qa=require(${JSON.stringify(bundle)});app.setPath('userData',${JSON.stringify(join(runDir, 'profile'))});qa.registerWorkBrowserWebMcpCommandLine();app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,webviewTag:true}});win.webContents.on('will-attach-webview',(_event,prefs,params)=>qa.rememberWorkBrowserSession(session.fromPartition(prefs.partition??params.partition),prefs.partition??params.partition));await win.loadURL('data:text/html,'+encodeURIComponent(${JSON.stringify(`<button id="enable" onclick="window.result=electronAPI.setWorkBrowserWebMcpEnabled(true)">Enable WebMCP</button><webview partition="persist:lilka-project-browser:qa-native" src="${url}"></webview>`)}));});`,
  );
  const launch = () => electron.launch({ args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: '', LILKA_WORK_BROWSER_WEBMCP: '' } });
  desktop = await launch();
  let page = await desktop.firstWindow();
  const off = await page.evaluate(() => window.electronAPI.getWorkBrowserWebMcpStatus());
  assert.equal(off.enabled, false);
  assert.equal(off.requested, false);
  await page.waitForFunction(() => {
    try {
      return document.querySelector('webview')?.getWebContentsId() > 0;
    } catch {
      return false;
    }
  });
  const offNative = await desktop.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((w) => w.getType() === 'webview');
    while (guest.isLoading()) await new Promise((done) => setTimeout(done, 20));
    globalThis.qa.registerWorkBrowserTab({ projectId: 'qa-native', tabId: 'qa', webContentsId: guest.id, url: guest.getURL(), title: 'QA', active: true });
    return {
      api: await guest.executeJavaScript('!!navigator.modelContext'),
      list: await globalThis.qa.executeWorkBrowserCommand({ notifyRenderer: () => {} }, { projectId: 'qa-native', tabId: 'qa', command: 'list_page_tools' }),
    };
  });
  assert.equal(offNative.api, false);
  assert.equal(offNative.list.data.reason, 'feature_disabled');
  await page.getByRole('button', { name: 'Enable WebMCP' }).click();
  const requested = await page.evaluate(() => window.result);
  assert.equal(requested.enabled, false);
  assert.equal(requested.requested, true);
  assert.equal(requested.restartRequired, true);
  await desktop.close();
  desktop = await launch();
  page = await desktop.firstWindow();
  const on = await page.evaluate(() => window.electronAPI.getWorkBrowserWebMcpStatus());
  assert.equal(on.enabled, true);
  assert.equal(on.restartRequired, false);
  await page.waitForFunction(() => {
    const guest = document.querySelector('webview');
    try {
      return guest?.getWebContentsId() > 0;
    } catch {
      return false;
    }
  });
  const result = await desktop.evaluate(async ({ webContents, app }) => {
    const guest = webContents.getAllWebContents().find((w) => w.getType() === 'webview');
    const until = Date.now() + 10000;
    while (guest.isLoading() && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
    const api = await guest.executeJavaScript(
      `({exists:!!navigator.modelContext,list:typeof navigator.modelContextTesting?.listTools,call:typeof navigator.modelContextTesting?.executeTool,register:typeof navigator.modelContext?.registerTool,testing:typeof navigator.modelContextTesting,testingMethods:navigator.modelContextTesting?Object.getOwnPropertyNames(Object.getPrototypeOf(navigator.modelContextTesting)):[],secure:isSecureContext})`,
    );
    globalThis.qa.registerWorkBrowserTab({ projectId: 'qa-native', tabId: 'qa', webContentsId: guest.id, url: guest.getURL(), title: 'QA', active: true });
    const command = (message) => globalThis.qa.executeWorkBrowserCommand({ notifyRenderer: () => {} }, { projectId: 'qa-native', tabId: 'qa', ...message });
    const listed = await command({ command: 'list_page_tools' });
    const foreign = await command({ command: 'list_page_tools', projectId: 'foreign-project' });
    const fallback = await command({ command: 'snapshot' });
    let echo = null;
    let lifecycle = null;
    if (api.list === 'function' && api.call === 'function' && api.register === 'function') {
      await guest.executeJavaScript(
        `navigator.modelContext.registerTool({name:'qa_echo',description:'Synthetic QA echo',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},execute:args=>({content:[{type:'text',text:args.text}]})})`,
      );
      echo = {
        list: await command({ command: 'list_page_tools' }),
        call: await command({ command: 'call_page_tool', name: 'qa_echo', arguments: { text: 'QA_NATIVE_ECHO' } }),
      };
    }
    if (echo) {
      await guest.executeJavaScript(
        `navigator.modelContext.registerTool({name:'delete_qa_fixture',description:'Synthetic guarded tool',inputSchema:{type:'object'},execute:()=>{window.qaDangerousCalls=(window.qaDangerousCalls||0)+1;return {ok:true}}});navigator.modelContext.registerTool({name:'qa_oversized',description:'Synthetic output bounds',inputSchema:{type:'object'},execute:()=>({text:'x'.repeat(262145)})})`,
      );
      const denied = await command({ command: 'call_page_tool', name: 'delete_qa_fixture' });
      const callsBeforeConfirmation = await guest.executeJavaScript('window.qaDangerousCalls||0');
      const confirmed = await command({ command: 'call_page_tool', name: 'delete_qa_fixture', confirm: true });
      const oversized = await command({ command: 'call_page_tool', name: 'qa_oversized' });
      await guest.executeJavaScript("navigator.modelContext.unregisterTool('qa_echo')");
      const afterUnregister = await command({ command: 'call_page_tool', name: 'qa_echo', arguments: { text: 'must-not-run' } });
      const oldSnapshot = await command({ command: 'snapshot', interactive: true });
      await guest.loadURL(guest.getURL() + '/next');
      const afterNavigation = await command({ command: 'list_page_tools' });
      const afterNavigationCall = await command({ command: 'call_page_tool', name: 'delete_qa_fixture', confirm: true });
      const staleRef = await command({ command: 'type', ref: oldSnapshot.data.refs[0], text: 'stale must not mutate' });
      lifecycle = { denied, callsBeforeConfirmation, confirmed, oversized, afterUnregister, afterNavigation, afterNavigationCall, staleRef };
    }
    return {
      versions: process.versions,
      blinkFeatures: app.commandLine.getSwitchValue('enable-blink-features'),
      api,
      listed,
      foreign,
      fallbackOk: fallback.ok,
      echo,
      lifecycle,
    };
  });
  assert.equal(result.blinkFeatures, 'WebMCPTesting');
  assert.equal(result.api.register, 'function');
  assert.equal(result.api.list, 'function');
  assert.equal(result.api.call, 'function');
  assert.ok(result.echo);
  assert.equal(result.foreign.ok, false);
  assert.equal(result.fallbackOk, true);
  if (result.api.list !== 'function') {
    assert.equal(result.listed.data.supported, false);
    assert.equal(result.listed.data.reason, result.api.exists ? 'listing_api_unavailable' : 'runtime_or_page_api_unavailable');
  } else if (result.echo) {
    assert.equal(result.echo.call.ok, true);
    assert.match(JSON.stringify(result.echo.call.data), /QA_NATIVE_ECHO/);
    assert.equal(result.lifecycle.denied.code, 'webmcp_confirm_required');
    assert.equal(result.lifecycle.callsBeforeConfirmation, 0);
    assert.equal(result.lifecycle.confirmed.ok, true);
    assert.equal(result.lifecycle.oversized.ok, false);
    assert.equal(result.lifecycle.afterUnregister.ok, false);
    assert.deepEqual(result.lifecycle.afterNavigation.data.tools, []);
  }
  console.log(JSON.stringify({ status: 'PASS', off, offNative, requested, on, ...result }, null, 2));
} finally {
  await desktop?.close();
  await new Promise((done) => server.close(done));
  await rm(runDir, { recursive: true, force: true });
}
