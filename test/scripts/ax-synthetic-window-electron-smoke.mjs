#!/usr/bin/env node
/** Native AX acts only on a dedicated Electron process/window. No global fallback. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = await mkdtemp(join(tmpdir(), 'lilka-ax-own-window-'));
const marker = randomUUID();
let app;
try {
  const entry = join(temporary, 'entry.ts'),
    bundle = join(temporary, 'bundle.cjs');
  await writeFile(
    entry,
    `export * from '${root}/src/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';export * from '${root}/src/server/lilka/tools/outbound/tools/system/computer-use/input/targeted-mac.strategy';`,
  );
  execFileSync('bun', ['build', '--target=node', '--format=cjs', `--outfile=${bundle}`, entry], { cwd: root, stdio: 'pipe' });
  const html = join(temporary, 'fixture.html');
  await writeFile(
    html,
    `<title>AX Synthetic ${marker}</title><h1>Own AX fixture ${marker}</h1><input aria-label="QA field ${marker}" value="initial"><button aria-label="QA button ${marker}" onclick="document.body.dataset.clicks=String(Number(document.body.dataset.clicks||0)+1)">QA button ${marker}</button>`,
  );
  const main = join(temporary, 'main.cjs');
  await writeFile(
    main,
    `const {app,BrowserWindow}=require('electron');globalThis.qaHelpers=require(${JSON.stringify(bundle)});app.setPath('userData',${JSON.stringify(join(temporary, 'profile'))});app.whenReady().then(async()=>{app.setAccessibilitySupportEnabled(true);const win=new BrowserWindow({show:true,width:560,height:320});await win.loadFile(${JSON.stringify(html)});});`,
  );
  app = await electron.launch({ args: [main], env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: `QA button ${marker}`, exact: true }).waitFor();
  const action = await (async () => {
    const qaHelpers = createRequire(import.meta.url)(bundle);
    const native = qaHelpers.loadComputerUseNative({ candidates: [`${root}/output/native/computer-use/computer-use.node`] });
    if (!native || !native.axIsTrusted())
      return { status: 'SKIP', reason: 'Native AX unavailable or permission not granted; no prompt or actuation performed' };
    const pid = app.process().pid;
    const snapshot = JSON.parse(native.getAxElements(pid, 16));
    const field = snapshot.elements.find((element) => (element.name || '').includes(`QA field ${marker}`));
    const button = snapshot.elements.find((element) => (element.name || '').includes(`QA button ${marker}`));
    if (!field || !button) {
      native.releaseSnapshot(snapshot.snapshotId);
      return {
        status: 'SKIP',
        reason: 'Own synthetic field/button not exposed by native AX',
        ownElementCount: snapshot.elements.length,
        ownControls: snapshot.elements
          .filter((e) => ['AXTextField', 'AXButton', 'AXWindow', 'AXWebArea'].includes(e.role))
          .map((e) => ({ role: e.role, name: e.name, value: e.value })),
      };
    }
    const forbidden = () => {
      throw new Error('Global/coordinate fallback is forbidden in this QA');
    };
    const fallback = { click: forbidden, move: forbidden, drag: forbidden, type: forbidden, key: forbidden };
    const strategy = new qaHelpers.TargetedMacStrategy(native, fallback, (name) => (name === `AX QA ${marker}` ? pid : null));
    try {
      const typed = await strategy.type('QA ação 日本語', { appName: `AX QA ${marker}`, snapshotId: snapshot.snapshotId, elementId: field.elementId });
      const clicked = await strategy.click({ x: 0, y: 0 }, { appName: `AX QA ${marker}`, snapshotId: snapshot.snapshotId, elementId: button.elementId });
      native.releaseSnapshot(snapshot.snapshotId);
      let staleRejected = false;
      try {
        native.axPerformAction(snapshot.snapshotId, button.elementId, 'AXPress');
      } catch {
        staleRejected = true;
      }
      return {
        status: 'PASS',
        typedMode: typed.mode,
        clickedMode: clicked.mode,
        staleRejected,
        ownPid: pid,
        marker,
        remainingSnapshots: native.axSnapshotCount(),
      };
    } finally {
      native.releaseSnapshot(snapshot.snapshotId);
    }
  })();
  if (action.status === 'PASS') {
    const state = await page.evaluate(() => ({ value: document.querySelector('input').value, clicks: document.body.dataset.clicks }));
    assert.equal(state.value, 'QA ação 日本語');
    assert.equal(state.clicks, '1');
    assert.equal(action.typedMode, 'background-ax');
    assert.equal(action.clickedMode, 'background-ax');
    assert.equal(action.staleRejected, true);
    assert.equal(action.remainingSnapshots, 0);
    action.domVerified = true;
  }
  await writeFile(join(root, 'docs/sdd/evidence/desktop-real-ux-audit-20261017/ax-synthetic-window-native-proof.json'), JSON.stringify(action, null, 2));
  console.log(JSON.stringify(action));
} finally {
  await app?.close();
  await rm(temporary, { recursive: true, force: true });
}
