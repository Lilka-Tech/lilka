import { randomBytes } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { COLD_STARTUP_KIND, preparePopulatedColdFixture } from '../fixtures/datasets/startup-populated-cold.ts';
import { verifyPopulatedColdStartup } from '../scenarios/startup-populated-cold.mjs';
import { runWithHarnessSignals } from './cancellation.mjs';
import { createHarnessEnvironment } from './environment.mjs';
import { runPackagedScenario } from './packaged-runner.mjs';
import { createHarnessSupervisor } from './supervisor.mjs';
/** Install before listen so actual close evidence survives Bun eager stop behavior. */
export function ownColdPlatformServer(server) {
  const state = { everListening: false, closed: false, sockets: new Set(), operation: null, capacityFailure: false };
  server.on('listening', () => {
    state.everListening = true;
  });
  server.on('close', () => {
    state.closed = true;
  });
  server.on('connection', (socket) => {
    if (state.sockets.size >= 128) {
      state.capacityFailure = true;
      socket.destroy();
      return;
    }
    state.sockets.add(socket);
    socket.once('close', () => state.sockets.delete(socket));
  });
  return {
    close() {
      if (state.operation) return state.operation;
      state.operation = new Promise((resolve, reject) => {
        const wasListening = server.listening;
        let callbackDone = !wasListening,
          callbackError = null,
          timer;
        const finish = () => {
          if ((!state.everListening || state.closed) && state.sockets.size === 0 && callbackDone) {
            clearTimeout(timer);
            server.removeListener('close', finish);
            if (callbackError && !(callbackError.code === 'ERR_SERVER_NOT_RUNNING' && state.closed && !server.listening)) reject(callbackError);
            else if (state.capacityFailure) reject(Error('COLD_HTTP_SOCKET_CAPACITY'));
            else
              resolve({
                status: 'actual-http-server-closed',
                wasListening,
                everListening: state.everListening,
                closedObserved: state.closed,
                remainingSockets: 0,
                closeCallback: callbackError ? 'already-stopped-with-observed-close' : 'success',
              });
          }
        };
        server.on('close', finish);
        timer = setTimeout(() => {
          server.removeListener('close', finish);
          reject(Error('COLD_HTTP_CLOSE_DEADLINE'));
        }, 2000);
        for (const socket of state.sockets) socket.once('close', finish);
        try {
          if (wasListening)
            server.close((error) => {
              callbackDone = true;
              callbackError = error ?? null;
              finish();
            });
          else if (state.everListening && !state.closed) throw Error('COLD_HTTP_CLOSE_UNCONFIRMED');
          // Bun1.4.2 may stop the listener here; close was requested first and its real event is mandatory.
          server.closeAllConnections();
          for (const socket of state.sockets) socket.destroy();
          finish();
        } catch (error) {
          clearTimeout(timer);
          server.removeListener('close', finish);
          reject(error);
        }
      });
      return state.operation;
    },
  };
}
export function parseColdStartupArguments(argv) {
  const fields = ['--profile', '--app', '--receipt', '--output', '--font-asset'],
    values = {};
  let execute = 0;
  for (const item of argv) {
    if (item === '--execute-owned-populated-cold') {
      execute++;
      continue;
    }
    const key = fields.find((key) => item.startsWith(key + '='));
    if (!key || values[key] !== undefined || !item.slice(key.length + 1)) throw Error('COLD_UNKNOWN_OR_DUPLICATE_ARGUMENT');
    values[key] = item.slice(key.length + 1);
  }
  if (execute !== 1 || fields.some((key) => values[key] === undefined)) throw Error('COLD_EXPLICIT_INPUTS_REQUIRED');
  if (!['representative', 'large'].includes(values['--profile'])) throw Error('COLD_PROFILE_INVALID');
  for (const key of fields.filter((key) => key !== '--profile')) if (!path.isAbsolute(values[key])) throw Error('COLD_ABSOLUTE_INPUT_REQUIRED');
  return {
    profile: values['--profile'],
    appPath: values['--app'],
    receipt: values['--receipt'],
    output: values['--output'],
    fontAssets: [values['--font-asset']],
  };
}
export async function main(argv = process.argv.slice(2), { signal } = {}) {
  signal?.throwIfAborted();
  const { profile, appPath, receipt, output, fontAssets } = parseColdStartupArguments(argv);
  if (process.platform !== 'darwin') throw Error('COLD_PROFILE_NATIVE_MAC_REQUIRED');
  signal?.throwIfAborted();
  const buildProof = JSON.parse(await readFile(receipt, 'utf8'));
  await mkdir(output);
  const environment = await createHarnessEnvironment();
  let supervisor, server, platformOwnership, report, primary, cleanup, platformCleanup;
  try {
    signal?.throwIfAborted();
    const cpuDirectory = path.join(environment.paths.artifacts, 'startup-cpu');
    await mkdir(cpuDirectory);
    const cpuNonce = randomBytes(24).toString('hex');
    await writeFile(path.join(cpuDirectory, 'capability.json'), JSON.stringify({ kind: 'sc01-cpu-preload-v1', nonce: cpuNonce }));
    const preload = path.join(cpuDirectory, 'preload.mjs');
    await copyFile(new URL('../fixtures/native/startup-cpu-preload.mjs', import.meta.url), preload);
    environment.env.BUN_OPTIONS = `--preload=${preload}`;
    environment.env.LILKA_STARTUP_CPU_DIRECTORY = cpuDirectory;
    environment.env.LILKA_STARTUP_CPU_NONCE = cpuNonce;
    supervisor = await createHarnessSupervisor({ environment, repoRoot: process.cwd(), fontAssets });
    server = createServer((_request, response) => {
      response.writeHead(503);
      response.end('NO_EXTERNAL_PLATFORM');
    });
    platformOwnership = ownColdPlatformServer(server);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    let descriptor;
    report = await runPackagedScenario({
      environment,
      supervisor,
      appPath,
      buildProof,
      workspaceRoot: process.cwd(),
      platformOrigin: `http://127.0.0.1:${server.address().port}`,
      outerSeatbeltOnly: true,
      timeoutMs: 600000,
      signal,
      coldStartupFixture: {
        kind: COLD_STARTUP_KIND,
        prepare: async ({ environment, build }) => {
          descriptor = await preparePopulatedColdFixture({ environment, build, profile, signal });
          await writeFile(path.join(environment.paths.artifacts, 'cold-before-first-spawn.json'), JSON.stringify(descriptor, null, 2));
          return descriptor;
        },
      },
      scenario: (context) => verifyPopulatedColdStartup(context, { descriptor, cpuDirectory, cpuNonce }),
    });
    signal?.throwIfAborted();
    if (report.launchAttempts !== 1) throw Error('COLD_FIRST_PACKAGED_PROCESS_ONLY');
    if (report.status !== 'quality-passed-performance-inconclusive') throw Error('COLD_PACKAGED_FAILED');
  } catch (error) {
    primary = error;
  } finally {
    const results = await Promise.allSettled([supervisor?.close(), platformOwnership?.close()]);
    cleanup = results[0].status === 'fulfilled' ? results[0].value : null;
    platformCleanup = results[1].status === 'fulfilled' ? results[1].value : null;
    const failed = results.find((r) => r.status === 'rejected');
    if (failed && !primary) primary = failed.reason;
    const cleanupVerified = cleanup?.status === 'exit-confirmed' && cleanup.remaining === 0;
    if (!cleanupVerified) primary ??= Error('COLD_OWNERSHIP_UNCONFIRMED');
    await writeFile(
      path.join(environment.paths.artifacts, 'cold-launch-result.json'),
      JSON.stringify(
        {
          status: primary ? 'failed' : 'passed',
          profile,
          report,
          error: primary ? String(primary.message).slice(0, 1024) : null,
          cleanup,
          platformCleanup,
          performanceAcceptance: false,
        },
        null,
        2,
      ),
    );
    await cp(environment.paths.artifacts, path.join(output, 'artifacts'), { recursive: true });
    if (cleanupVerified) await environment.cleanup();
    else {
      await writeFile(path.join(output, 'preserved-root.json'), JSON.stringify({ root: environment.root, reason: 'owned exit not confirmed' }));
    }
  }
  process.stdout.write(JSON.stringify({ status: primary ? 'failed' : 'passed', output, profile }) + '\n');
  if (primary) throw primary;
}
if (import.meta.main) await runWithHarnessSignals(({ signal }) => main(process.argv.slice(2), { signal }));
