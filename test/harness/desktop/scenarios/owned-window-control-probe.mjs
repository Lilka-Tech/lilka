import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { createLoopbackPortManifest } from '../runner/loopback-port-manifest.mjs';
import { createOwnedWindowController } from '../runner/owned-window-controller.mjs';
import { createHarnessSupervisor } from '../runner/supervisor.mjs';

if (process.argv[2] !== '--owned-electron-window-probe') throw Error('Explicit owned Electron window probe flag required');
const env = await createHarnessEnvironment();
let supervisor,
  allocator,
  controller,
  report = { status: 'failed', productionFlagsEquivalent: false },
  guard;
try {
  allocator = await createLoopbackPortManifest({ environment: env, roles: { 'isolation-probe': 1, inspector: 1 } });
  supervisor = await createHarnessSupervisor({ environment: env, loopbackAllocator: allocator });
  const isolation = await supervisor.proveIsolation();
  if (!isolation.loopback || !isolation.externalDenied || !isolation.outsideWriteDenied || !isolation.envReadDenied)
    throw Error('Verified outer OS policy required');
  const port = (await allocator.take('inspector')).port;
  const html = path.join(env.paths.data, 'owned-window.html');
  await writeFile(html, '<!doctype html><title>Private window fixture</title><p>Owned fixture only</p>');
  const executable = await realpath(path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'));
  const child = await supervisor.spawn(
    executable,
    ['--no-sandbox', `--inspect=127.0.0.1:${port}`, path.resolve('test/harness/desktop/fixtures/native-window-control/entry.cjs')],
    { role: 'electron-main', env: { ...env.env, LILKA_WINDOW_PROBE_HTML: html } },
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output = (output + chunk.toString()).slice(-8192);
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString()).slice(-8192);
  });
  guard = setTimeout(() => {
    void supervisor.stopOwned();
  }, 25000);
  const deadline = performance.now() + 10000;
  while (!output.includes('"ready":true')) {
    if (child.exitCode !== null || child.signalCode) throw Error(`Owned Electron exited: ${stderr}`);
    if (performance.now() > deadline) throw Error(`Owned Electron ready deadline: ${stderr}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  controller = await createOwnedWindowController({ port, pid: child.pid, executable, supervisor, rendererUrl: pathToFileURL(html).href });
  const before = await controller.snapshot(),
    hidden = await controller.minimize(),
    restored = await controller.restore();
  if (
    before.nativeMinimized ||
    !hidden.nativeMinimized ||
    restored.nativeMinimized ||
    !restored.isVisible ||
    before.windowId !== hidden.windowId ||
    before.windowId !== restored.windowId
  )
    throw Error('Native state oracle failed');
  report = { ...report, status: 'passed', isolation, before, hidden, restored, scope: 'private Electron fixture, not packaged Lilka acceptance' };
} catch (error) {
  report.error = String(error.message).slice(0, 2048);
} finally {
  clearTimeout(guard);
  try {
    await controller?.close();
  } catch (error) {
    report.status = 'failed';
    report.inspectorCleanupError = String(error.message).slice(0, 1024);
  }
  try {
    report.cleanup = supervisor ? await supervisor.close() : { status: 'exit-confirmed', remaining: 0, prelaunch: true };
    await allocator?.close();
  } catch (error) {
    report.status = 'failed';
    report.cleanupError = String(error.message).slice(0, 1024);
  }
  await writeFile(path.join(env.paths.artifacts, 'owned-window-probe.json'), JSON.stringify(report, null, 2));
  if (report.cleanup?.status === 'exit-confirmed' && report.cleanup.remaining === 0) await env.cleanup({ preserveArtifacts: true });
  console.log(JSON.stringify({ status: report.status, artifact: path.join(env.paths.artifacts, 'owned-window-probe.json') }));
}
if (report.status !== 'passed') process.exitCode = 1;
