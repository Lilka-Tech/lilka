import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGuestLifecycleFixture } from '../fixtures/browser-pages/index.mjs';
export function assertNativeSessionDownload(events) {
  const expected = createHash('sha256')
    .update(Buffer.concat([Buffer.alloc(1024, 65), Buffer.alloc(65536 - 1024, 66)]))
    .digest('hex');
  if (
    events.length !== 5 ||
    events[0].stage !== 'held' ||
    events[0].mode !== 'complete' ||
    events[0].downloads !== 1 ||
    events[1].stage !== 'result' ||
    events[1].mode !== 'complete' ||
    events[1].state !== 'completed' ||
    events[1].downloads !== 0 ||
    events[1].bytes !== 65536 ||
    events[1].sha256 !== expected ||
    events[2].stage !== 'held' ||
    events[2].mode !== 'cancel' ||
    events[2].downloads !== 1 ||
    events[3].stage !== 'result' ||
    events[3].mode !== 'cancel' ||
    events[3].state !== 'cancelled' ||
    events[3].downloads !== 0 ||
    events[4].stage !== 'passed' ||
    events[4].registryReleased !== true
  )
    throw Error('NATIVE_SESSION_DOWNLOAD_ORACLE_FAILED');
  return { bytes: 65536, sha256: expected, completed: true, cancelled: true, registryReleased: true };
}
export function nativeDownloadFixtureDirectory(environment) {
  if (typeof environment?.root !== 'string' || !path.isAbsolute(environment.root)) throw Error('NATIVE_DOWNLOAD_PRIVATE_ROOT_REQUIRED');
  return path.join(environment.root, 'fixtures', 'native-session-download');
}
export async function verifyNativeSessionDownload(context, _registerFixture, { spawnOwned, electronExecutable } = {}) {
  if (typeof spawnOwned !== 'function') throw Error('NATIVE_DOWNLOAD_OWNED_SPAWN_REQUIRED');
  const { environment, signal } = context,
    directory = nativeDownloadFixtureDirectory(environment);
  await mkdir(directory, { recursive: true });
  const source = fileURLToPath(new URL('../../../../src/client/lilka/electron/work-browser-guest-lifecycle.ts', import.meta.url));
  const product = await readFile(source, 'utf8'),
    compiled = new Bun.Transpiler({ loader: 'ts', target: 'node' }).transformSync(product);
  await writeFile(path.join(directory, 'product-lifecycle.mjs'), compiled);
  await writeFile(path.join(directory, 'entry.mjs'), await readFile(new URL('../fixtures/native-session-download/entry.mjs', import.meta.url)));
  await writeFile(path.join(directory, 'close-guest.mjs'), await readFile(new URL('../fixtures/native-session-download/close-guest.mjs', import.meta.url)));
  const executable = await realpath(
      electronExecutable ?? fileURLToPath(new URL('../../../../node_modules/electron/dist/Electron.app/Contents/MacOS/Electron', import.meta.url)),
    ),
    fixture = await createGuestLifecycleFixture(),
    nonce = randomBytes(24).toString('hex'),
    events = [],
    phases = [];
  let child,
    lines,
    error,
    exited,
    stderrBytes = 0,
    stderrTail = '',
    invalidEvent;
  try {
    child = await spawnOwned(executable, ['--no-sandbox', path.join(directory, 'entry.mjs'), directory, fixture.origin, nonce], {
      role: 'native-session-download-fixture',
      cwd: directory,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (!child.stdout || !child.stderr) throw Error('NATIVE_DOWNLOAD_PIPE_REQUIRED');
    exited = new Promise((resolve, reject) => {
      child.once('close', (code) => resolve(code));
      child.once('error', reject);
    });
    child.stderr.on('data', (data) => {
      stderrBytes += data.length;
      stderrTail = (stderrTail + data.toString('utf8')).slice(-4096);
    });
    lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      try {
        if (line.length > 8192) throw Error('NATIVE_DOWNLOAD_EVENT_TOO_LARGE');
        const event = JSON.parse(line);
        if (event.nonce !== nonce || events.length >= 8) {
          invalidEvent = {
            lineBytes: Buffer.byteLength(line),
            lineSha256: createHash('sha256').update(line).digest('hex'),
            keys: Object.keys(event)
              .slice(0, 16)
              .map((key) => key.slice(0, 64)),
            nonceType: typeof event.nonce,
            nonceLength: typeof event.nonce === 'string' ? event.nonce.length : null,
            nonceMatches: event.nonce === nonce,
            eventCount: events.length,
            stage: typeof event.stage === 'string' ? event.stage.slice(0, 64) : null,
          };
          throw Error('NATIVE_DOWNLOAD_EVENT_INVALID');
        }
        delete event.nonce;
        if (event.kind === 'phase') {
          if (phases.length >= 8) throw Error('NATIVE_DOWNLOAD_PHASE_LIMIT');
          phases.push(event);
          return;
        }
        events.push(event);
        if (event.stage === 'held' && event.mode === 'complete') fixture.releaseDownloads();
      } catch (cause) {
        invalidEvent ??= { lineBytes: Buffer.byteLength(line), lineSha256: createHash('sha256').update(line).digest('hex'), parseFailed: true };
        error = cause;
        child.kill('SIGTERM');
      }
    });
    const abort = () => child.kill('SIGTERM');
    signal?.addEventListener('abort', abort, { once: true });
    let timer;
    let code;
    try {
      code = await Promise.race([
        exited,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(Error('NATIVE_DOWNLOAD_PROCESS_TIMEOUT'));
          }, 30000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    if (error) throw error;
    if (code !== 0) throw Error(`NATIVE_DOWNLOAD_PROCESS_EXIT:${code}`);
    const oracle = assertNativeSessionDownload(events);
    const report = {
      status: 'passed',
      scenario: 'native-session-download',
      acceptanceScope: 'separate-Electron-private-Session-with-production-lifecycle-source',
      notPackagedBundleSession: true,
      innerChromiumSandboxDisabled: true,
      productionPerformanceAccepted: false,
      productSourceSha256: createHash('sha256').update(product).digest('hex'),
      executable,
      events,
      phases,
      oracle,
      stderrBytes,
      fixture: fixture.snapshot(),
    };
    await writeFile(path.join(environment.paths.artifacts, 'native-session-download.json'), JSON.stringify(report, null, 2));
    return report;
  } catch (error) {
    await writeFile(
      path.join(environment.paths.artifacts, 'native-session-download.json'),
      JSON.stringify(
        {
          status: 'failed',
          scenario: 'native-session-download',
          events,
          phases,
          stderrBytes,
          stderrTail,
          invalidEvent,
          failure: String(error.message).slice(0, 1024),
        },
        null,
        2,
      ),
    );
    throw error;
  } finally {
    try {
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        let timer;
        try {
          await Promise.race([
            exited,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(Error('NATIVE_DOWNLOAD_EXIT_NOT_CONFIRMED')), 5000);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
    } finally {
      lines?.close();
      fixture.releaseDownloads();
      await fixture.close();
    }
  }
}
