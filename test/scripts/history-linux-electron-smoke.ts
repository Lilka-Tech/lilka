/** Run bundled with Electron under an isolated X11 display, never a user display.
 * Real Electron screenshots + X11 metadata + AT-SPI + private native spool.
 * HTTP admission/receipts are fixtures, not the Lilka server or agency pipeline.
 */

import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { app, desktopCapturer, nativeImage } from 'electron';
import { HistoryDesktopSpool } from '@/client/lilka/electron/history-desktop-spool';
import { HistoryObserver } from '@/client/lilka/electron/history-observer';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { historySegmentIdentity } from '@/server/shared/helpers/history-segment-identity';
import type { CapturedHistory } from '@/server/shared/schemas/history-capture.schema';

const run = promisify(execFile);
const fixtures: ReturnType<typeof spawn>[] = [];
const token = randomUUID();
const config = {
  principalId: randomUUID(),
  deviceId: randomUUID(),
  version: 1,
  policy: HistoryPolicySchema.parse({ enabled: true }),
};
const published = new Map<string, string[]>();
let segmentAttempts = 0;
const server = createServer(async (request, response) => {
  if (request.headers['x-lilka-history-token'] !== token) {
    response.writeHead(403).end();
    return;
  }
  response.setHeader('content-type', 'application/json');
  if (request.url === '/history-capture/configuration') {
    response.end(JSON.stringify(config));
    return;
  }
  let body = '';
  for await (const chunk of request) body += chunk;
  const payload = JSON.parse(body);
  if (request.url === '/history-capture/status') {
    response.end(JSON.stringify({ id: payload.id }));
    return;
  }
  if (request.url === '/history-capture/segments') {
    segmentAttempts++;
    const { segmentId } = historySegmentIdentity(config.principalId, payload.events);
    if (!published.has(segmentId))
      published.set(
        segmentId,
        payload.events.map(() => randomUUID()),
      );
    // Simulate server publication followed by an ambiguous transport failure.
    if (segmentAttempts === 1) {
      response.writeHead(503).end();
      return;
    }
    response.end(JSON.stringify({ segmentId, sourceIds: published.get(segmentId) }));
    return;
  }
  response.writeHead(404).end();
});
let observer: HistoryObserver | undefined;
async function window(secure: boolean) {
  const title = secure ? 'Synthetic Secure Fixture' : 'Synthetic Capture Fixture';
  const child = spawn(
    '/usr/bin/python3',
    [
      '-c',
      `import gi
gi.require_version('Gtk','3.0')
from gi.repository import Gtk, GLib
window=Gtk.Window(title=${JSON.stringify(title)})
window.set_default_size(500,200)
entry=Gtk.Entry()
entry.set_visibility(${secure ? 'False' : 'True'})
entry.set_text(${JSON.stringify(secure ? 'SECRET_MUST_NOT_PERSIST' : 'SYNTHETIC_CAPTURE_TEXT')})
window.add(entry)
window.connect('destroy',Gtk.main_quit)
window.show_all(); window.present()
GLib.timeout_add_seconds(45,Gtk.main_quit)
Gtk.main()
`,
    ],
    { stdio: 'ignore', env: { ...process.env, NO_AT_BRIDGE: '0' } },
  );
  fixtures.push(child);
  let id = '';
  for (let i = 0; i < 30 && !id; i++) {
    try {
      id = (
        await run('/usr/bin/xdotool', ['search', '--name', `^${title}$`], {
          timeout: 1000,
        })
      ).stdout
        .trim()
        .split('\n')[0]!;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(id, 'GTK window must exist');
  await run('/usr/bin/xdotool', ['windowactivate', '--sync', id], {
    timeout: 3000,
  });
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 1600, height: 1000 },
  });
  const source = sources.find((item) => item.name === title);
  assert.ok(source, 'Electron must enumerate the actual GTK surface');
  assert.equal(Number(source.id.split(':')[1]), Number(id));
  return source.id;
}

async function main() {
  assert.equal(process.platform, 'linux');
  assert.equal(process.env.LILKA_HISTORY_ELECTRON_X11, '1', 'Requires explicit isolated test environment');
  assert.equal(process.env.XDG_SESSION_TYPE, 'x11');
  await app.whenReady();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const staged: CapturedHistory[] = [];
  const directory = await mkdtemp(join(tmpdir(), 'history-electron-fixture-'));
  class ObservedSpool extends HistoryDesktopSpool {
    override async stage(principal: string, event: CapturedHistory) {
      await super.stage(principal, event);
      staged.push(event);
    }
  }
  const spool = new ObservedSpool(directory);
  const baseUrl = `http://127.0.0.1:${address.port}`;
  observer = new HistoryObserver(baseUrl, token, directory, spool);
  const sample = () => (observer as any).sample() as Promise<void>;
  await sample();
  assert.equal(staged.length, 0, 'No capture without selected surface');
  const normal = await window(false);
  observer.selectSurface(normal);
  await sample();
  // GTK may register with the accessibility bus after its X11 window appears.
  // Exercise recovery from that real unavailable state, with bounded retries.
  for (let attempt = 0; attempt < 10 && observer.status().state === 'unavailable'; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    observer.selectSurface(normal);
    await sample();
  }
  assert.equal(observer.status().state, 'capturing');
  assert.equal(staged.length, 1);
  assert.equal(staged[0]!.accessibilityAvailable, true);
  assert.match(staged[0]!.text, /SYNTHETIC_CAPTURE_TEXT/);
  assert.ok(staged[0]!.screenshot);
  const image = nativeImage.createFromBuffer(Buffer.from(staged[0]!.screenshot!.data, 'base64'));
  assert.equal(image.isEmpty(), false);
  assert.ok(image.getSize().width > 0 && image.getSize().height > 0);
  config.policy.excludedApps = [staged[0]!.appId!];
  observer.selectSurface(normal);
  await sample();
  assert.equal(observer.status().state, 'paused');
  assert.equal(staged.length, 1);
  config.policy.excludedApps = [];
  observer.selectSurface(await window(true));
  await sample();
  assert.equal(observer.status().state, 'paused');
  assert.equal(staged.length, 1, 'Discard image and text when password area is present');
  config.policy.enabled = false;
  await sample();
  assert.equal(observer.status().state, 'disabled');
  assert.equal(staged.length, 1);
  observer.stop();
  const reopened = new HistoryDesktopSpool(directory);
  assert.deepEqual(
    await reopened.recover(config.principalId, config.deviceId, config.version),
    staged,
    'Reopened private spool must preserve the exact event including image and identity',
  );
  assert.deepEqual(await reopened.recover(randomUUID(), config.deviceId, config.version), []);
  config.policy.enabled = true;
  observer = new HistoryObserver(baseUrl, token, directory);
  await sample();
  assert.equal(observer.status().state, 'error');
  assert.equal(segmentAttempts, 1);
  assert.equal(published.size, 1);
  assert.equal((await reopened.recover(config.principalId, config.deviceId, config.version)).length, 1);
  observer.stop();
  observer = new HistoryObserver(baseUrl, token, directory);
  await sample();
  assert.equal(segmentAttempts, 2);
  assert.equal(published.size, 1, 'Retry identity must remain stable after observer recreation');
  assert.deepEqual(await reopened.recover(config.principalId, config.deviceId, config.version), []);
  assert.equal(staged.length, 1, 'Recovery must not recapture the current password window');
  assert.equal(observer.status().statusDeliveryError, false);
  console.log(
    'PASS: Electron X11 screenshot + bound AT-SPI text + private spool recovery; selection, exclusions, password discard, disable, ambiguous receipt retry without recapture',
  );
}

const deadline = setTimeout(() => {
  console.error('Electron history smoke timed out');
  app.exit(1);
}, 50_000);
main().then(
  () => cleanup(0),
  (error) => {
    console.error(error);
    cleanup(1);
  },
);
function cleanup(code: number) {
  clearTimeout(deadline);
  observer?.stop();
  for (const child of fixtures) child.kill('SIGTERM');
  server.close();
  app.exit(code);
}
