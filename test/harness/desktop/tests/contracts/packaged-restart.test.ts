import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { BLOCKED_LOCAL_SERVICE_PORTS, DEFAULT_ENDPOINT_SOURCES } from '../../runner/local-endpoints.mjs';
import {
  awaitOwnedLaunchOperation,
  createAttachmentDisposalTracker,
  hashFile,
  packagedPaths,
  runPackagedScenario,
  sourceFingerprint,
} from '../../runner/packaged-runner.mjs';

async function fixture({
  preseed = false,
  stopFails = false,
  wrongSecondPid = false,
  stuckBrowser = false,
  failedLaunchSignal = null as NodeJS.Signals | null,
  failureSignals = {} as Record<number, NodeJS.Signals>,
} = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-restart-contract-'));
  const data = path.join(root, 'data');
  await mkdir(data);
  execFileSync('git', ['init', '--quiet', root]);
  for (const file of DEFAULT_ENDPOINT_SOURCES) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), '// synthetic contract, no external endpoint');
  }
  const appPath = path.join(root, 'fixture.app');
  const files = packagedPaths(appPath);
  for (const file of Object.values(files)) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'synthetic packaged bytes');
  }
  const buildProof = {
    sourceFingerprint: await sourceFingerprint(root),
    appSha256: await hashFile(files.asar),
    serverSha256: await hashFile(files.server),
  };
  const environment = {
    root,
    runId: 'private-restart-contract',
    env: {
      HOME: path.join(root, 'home'),
      LILKA_DATA_DIR: data,
      LILKA_DATABASE_PATH: path.join(data, 'lilka.db'),
    },
    paths: { data, artifacts: path.join(root, 'artifacts') },
  };
  if (preseed) await writeFile(environment.env.LILKA_DATABASE_PATH, 'preexisting');
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      Response.json({
        product: 'lilka',
        runtime: 'desktop',
        database: 'ready',
      }),
  });
  const endpoint = `http://127.0.0.1:${server.port}`;
  let spawns = 0,
    stops = 0,
    closes = 0;
  let owned: number[] = [];
  const launches: any[] = [];
  const browserCloses: number[] = [];
  const stopOptions: any[] = [];
  const supervisor = {
    proveIsolation: async () => ({
      loopback: true,
      externalDenied: true,
      outsideWriteDenied: true,
      envReadDenied: true,
      enforcement: 'fake-contract-only',
      localServicePortsDenied: [...BLOCKED_LOCAL_SERVICE_PORTS],
    }),
    snapshot: () => owned.map((pid) => ({ pid, startTime: 'private-' + pid })),
    spawn: async (command: string, args: string[], options: any) => {
      spawns++;
      const pid = 60000 + spawns;
      owned = [pid];
      launches.push({ command, args, options });
      await writeFile(
        path.join(data, 'runtime-endpoint.json'),
        JSON.stringify({
          host: '127.0.0.1',
          port: server.port,
          pid: wrongSecondPid && spawns === 2 ? 9999999 : pid,
        }),
      );
      if (spawns === 1) await writeFile(environment.env.LILKA_DATABASE_PATH, 'private durable marker');
      return {
        pid,
        exitCode: null,
        signalCode: failureSignals[spawns] ?? (spawns === 2 ? failedLaunchSignal : null),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      };
    },
    stopOwned: async (options: any) => {
      stopOptions.push(options);
      stops++;
      if (stopFails) return { status: 'failed', remaining: 1 };
      owned = [];
      return { status: 'exit-confirmed', remaining: 0 };
    },
    close: async () => {
      closes++;
      owned = [];
      return { status: 'exit-confirmed', remaining: 0 };
    },
  };
  const connectBrowser = async () => {
    const incarnation = spawns;
    const page = {
      waitForFunction: async () => {},
      evaluate: async () => endpoint,
      screenshot: async () => {},
    };
    return {
      contexts: () => [{ pages: () => [page] }],
      close: () => {
        browserCloses.push(incarnation);
        return stuckBrowser && incarnation === 1 ? new Promise(() => {}) : Promise.resolve();
      },
    };
  };
  return {
    environment,
    supervisor,
    connectBrowser,
    appPath,
    buildProof,
    workspaceRoot: root,
    platformOrigin: endpoint,
    timeoutMs: 10000,
    browserCloseTimeoutMs: 20,
    files,
    launches,
    browserCloses,
    stopOptions,
    counts: () => ({ spawns, stops, closes }),
    cleanup: async () => {
      server.stop(true);
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('internal restart uses same private DB/build/environment, new CDP and owned endpoint; concurrent callers share one restart', async () => {
  const f = await fixture({ stuckBrowser: true });
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        const old = context.page;
        const a = context.restartApp();
        const b = context.restartApp();
        expect(a).toBe(b);
        const next = await a;
        expect(next.page).not.toBe(old);
        expect(next.client).not.toBe(context.client);
        expect(next.endpoint).toBe(context.endpoint);
        expect(await readFile(f.environment.env.LILKA_DATABASE_PATH, 'utf8')).toBe('private durable marker');
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.counts()).toEqual({ spawns: 2, stops: 1, closes: 1 });
    expect(report.backendIncarnations.length).toBe(2);
    expect(f.launches[0].command).toBe(f.launches[1].command);
    expect(f.launches[0].args).toEqual(f.launches[1].args);
    expect(f.launches[0].options.env.LILKA_DATABASE_PATH).toBe(f.launches[1].options.env.LILKA_DATABASE_PATH);
    expect(f.launches[0].options.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT).not.toBe(f.launches[1].options.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT);
    expect(report.restartPhases.map((x: any) => x.phase)).toEqual(['requested', 'cdp-close-error', 'owned-exit-confirmed', 'same-build-verified', 'ready']);
    expect(report.cleanup.status).toBe('exit-confirmed');
  } finally {
    await f.cleanup();
  }
});

for (const failure of ['stop', 'hash', 'executable', 'ownership', 'environment', 'database-symlink'])
  test(`restart rejects ${failure} failure without accepting an unverified incarnation`, async () => {
    const f = await fixture({
      stopFails: failure === 'stop',
      wrongSecondPid: failure === 'ownership',
    });
    try {
      const report = await runPackagedScenario({
        ...f,
        scenario: async (context: any) => {
          if (failure === 'hash') await writeFile(f.files.asar, 'changed bundle');
          if (failure === 'executable') await writeFile(f.files.executable, 'changed executable');
          if (failure === 'database-symlink') {
            const foreign = path.join(f.environment.root, 'other-fixture.db');
            await writeFile(foreign, 'synthetic outside-data marker');
            await rm(f.environment.env.LILKA_DATABASE_PATH);
            await symlink(foreign, f.environment.env.LILKA_DATABASE_PATH);
          }
          if (failure === 'environment') f.environment.env.HOME = '/foreign-home';
          await context.restartApp();
          return { status: 'passed' };
        },
      });
      expect(report.status).toBe('failed');
      expect(report.restartPhases.at(-1)?.phase).toBe('failed');
      expect(report.backendIncarnations.length).toBe(1);
      expect(f.counts().spawns).toBe(failure === 'ownership' ? 2 : 1);
      expect(f.counts().closes).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

test('restart support never admits preseeded data on first boot', async () => {
  const f = await fixture({ preseed: true });
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async () => ({ status: 'passed' }),
    });
    expect(report.status).toBe('setup-failed');
    expect(report.error.message).toContain('Fresh-data');
    expect(f.counts().spawns).toBe(0);
    expect(report.backendIncarnations).toEqual([]);
  } finally {
    await f.cleanup();
  }
});

test('explicit stopped-database fixture runs after verified exit and records DB hashes before launching same build', async () => {
  const f = await fixture();
  try {
    let prepared = 0;
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await context.restartApp({
          fixtureId: 'sc35-index-layout-contract-v1',
          prepareStoppedDatabase: async (state: any) => {
            prepared++;
            expect(f.counts().stops).toBe(1);
            expect(f.counts().spawns).toBe(1);
            expect(Object.isFrozen(state)).toBe(true);
            expect(state.databasePath).toBe(f.environment.env.LILKA_DATABASE_PATH);
            await writeFile(state.databasePath, 'private transformed marker');
            return { kind: 'contract-only-index-fixture' };
          },
        });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(prepared).toBe(1);
    expect(f.counts().spawns).toBe(2);
    const event = report.restartPhases.find((row: any) => row.phase === 'database-fixture-prepared');
    expect(event.fixtureId).toBe('sc35-index-layout-contract-v1');
    expect(event.before.database).not.toBe(event.after.database);
    expect(event.result.kind).toBe('contract-only-index-fixture');
  } finally {
    await f.cleanup();
  }
});
for (const failure of ['missing-id', 'throws', 'db-symlink', 'changes-build'])
  test(`explicit database fixture refuses ${failure} without relaunch`, async () => {
    const f = await fixture();
    try {
      const report = await runPackagedScenario({
        ...f,
        scenario: async (context: any) => {
          await context.restartApp({
            ...(failure === 'missing-id' ? {} : { fixtureId: 'sc35-negative-v1' }),
            prepareStoppedDatabase: async (state: any) => {
              if (failure === 'throws') throw Error('schema fixture rejected');
              if (failure === 'db-symlink') {
                const other = path.join(f.environment.root, 'other-fixture.sqlite');
                await writeFile(other, 'other private marker');
                await rm(state.databasePath);
                await symlink(other, state.databasePath);
              }
              if (failure === 'changes-build') await writeFile(f.files.asar, 'changed by fixture');
              return { kind: 'negative' };
            },
          });
          return { status: 'passed' };
        },
      });
      expect(report.status).toBe('failed');
      expect(f.counts().spawns).toBe(1);
      expect(report.backendIncarnations.length).toBe(1);
      expect(f.counts().closes).toBe(1);
    } finally {
      await f.cleanup();
    }
  });

async function sealRestartReference(f: any) {
  const root = path.join(f.workspaceRoot, 'dist-harness-baselines/original');
  const source = path.join(root, 'source'),
    appPath = path.join(root, 'app/Lilka.app');
  await mkdir(source, { recursive: true });
  const digest = (value: any) => createHash('sha256').update(value).digest('hex');
  const entries = [];
  for (const relative of [...DEFAULT_ENDPOINT_SOURCES].sort()) {
    const bytes = await readFile(path.join(f.workspaceRoot, relative));
    await mkdir(path.dirname(path.join(source, relative)), { recursive: true });
    await writeFile(path.join(source, relative), bytes);
    entries.push({
      path: relative,
      type: 'file',
      size: bytes.length,
      sha256: digest(bytes),
      executable: false,
    });
  }
  await mkdir(path.dirname(appPath), { recursive: true });
  await cp(f.appPath, appPath, { recursive: true });
  const tree: any[] = [];
  async function walk(dir: string) {
    for (const name of await readdir(dir)) {
      const file = path.join(dir, name),
        stat = await lstat(file),
        entry = { path: path.relative(appPath, file) };
      if (stat.isDirectory()) {
        tree.push({ ...entry, type: 'directory' });
        await walk(file);
      } else
        tree.push({
          ...entry,
          type: 'file',
          size: stat.size,
          sha256: digest(await readFile(file)),
          executable: false,
        });
    }
  }
  await walk(appPath);
  tree.sort((a, b) => (a.path < b.path ? -1 : 1));
  const manifest = JSON.stringify({
    schemaVersion: 1,
    algorithm: 'sourceFingerprint-v1-path-NUL-bytes-NUL-with-deleted-marker',
    sourceFingerprint: f.buildProof.sourceFingerprint,
    entries,
  });
  const receipt = JSON.stringify(f.buildProof);
  const reference = JSON.stringify({
    schemaVersion: 1,
    sourceRoot: 'source',
    appRoot: 'app/Lilka.app',
    sourceFingerprint: f.buildProof.sourceFingerprint,
    sourceManifestSha256: digest(manifest),
    originalReceiptSha256: digest(receipt),
    bundleTreeSha256: digest(JSON.stringify(tree)),
    originalAppSha256: f.buildProof.appSha256,
    originalServerSha256: f.buildProof.serverSha256,
  });
  for (const [name, data] of [
    ['baseline-reference.json', reference],
    ['source-manifest.json', manifest],
    ['original-build-receipt.json', receipt],
    ['bundle-tree.json', JSON.stringify({ schemaVersion: 1, entries: tree })],
  ])
    await writeFile(path.join(root, name), data);
  return {
    appPath,
    immutableReference: {
      referenceRoot: root,
      referenceSha256: digest(reference),
    },
  };
}
test('explicit original-reference to current build upgrade keeps private DB and verifies both receipts before spawning', async () => {
  const f = await fixture();
  try {
    const old = await sealRestartReference(f);
    await writeFile(path.join(f.workspaceRoot, DEFAULT_ENDPOINT_SOURCES[0]), '// new checkout source');
    const currentProof = {
      ...f.buildProof,
      sourceFingerprint: await sourceFingerprint(f.workspaceRoot),
    };
    const report = await runPackagedScenario({
      ...f,
      ...old,
      scenario: async (context: any) => {
        const marker = await readFile(f.environment.env.LILKA_DATABASE_PATH, 'utf8');
        await context.restartApp({
          upgradeBuild: { appPath: f.appPath, buildProof: currentProof },
        });
        expect(await readFile(f.environment.env.LILKA_DATABASE_PATH, 'utf8')).toBe(marker);
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(report.buildHistory).toHaveLength(2);
    expect(f.launches[0].command).not.toBe(f.launches[1].command);
    expect(f.counts().spawns).toBe(2);
  } finally {
    await f.cleanup();
  }
});
test('ordinary fresh build cannot use upgradeBuild escape hatch', async () => {
  const f = await fixture();
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await context.restartApp({
          upgradeBuild: { appPath: f.appPath, buildProof: f.buildProof },
        });
      },
    });
    expect(report.status).toBe('failed');
    expect(f.counts().spawns).toBe(1);
  } finally {
    await f.cleanup();
  }
});

test('explicit kill-owned restart sends SIGKILL only to supervisor mode and records crash phase', async () => {
  const f = await fixture();
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await context.restartApp({ termination: 'kill-owned' });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.stopOptions[0]).toEqual({ initialSignal: 'SIGKILL' });
    expect(report.restartPhases.find((p: any) => p.phase === 'requested').termination).toBe('kill-owned');
    expect(f.counts().spawns).toBe(2);
  } finally {
    await f.cleanup();
  }
});
test('unknown termination mode is rejected before stopping or launching another incarnation', async () => {
  const f = await fixture();
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await context.restartApp({ termination: 'kill-all' });
      },
    });
    expect(report.status).toBe('failed');
    expect(f.counts().stops).toBe(0);
    expect(f.counts().spawns).toBe(1);
  } finally {
    await f.cleanup();
  }
});

test('external cancellation aborts the active scenario and never reports quality success', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let scenarioSignal: any;
  try {
    const report = await runPackagedScenario({
      ...f,
      signal: abort.signal,
      scenario: async ({ signal }: any) => {
        scenarioSignal = signal;
        abort.abort(new Error('explicit fixture cancellation'));
        await new Promise((_, reject) => {
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      },
    });
    expect(scenarioSignal.aborted).toBe(true);
    expect(report.status).toBe('cancelled');
    expect(report.error.message).toBe('explicit fixture cancellation');
    expect(f.counts().closes).toBe(1);
    expect(report.cleanup.status).toBe('exit-confirmed');
    expect(report.phases.some((x: any) => x.phase === 'quality-complete')).toBe(false);
  } finally {
    await f.cleanup();
  }
});

test('already aborted external signal refuses even the first packaged spawn', async () => {
  const f = await fixture();
  const abort = new AbortController();
  abort.abort(new Error('cancel before launch'));
  try {
    const report = await runPackagedScenario({ ...f, signal: abort.signal, scenario: async () => ({ status: 'passed' }) });
    expect(report.status).toBe('cancelled');
    expect(f.counts().spawns).toBe(0);
    expect(f.counts().closes).toBe(1);
  } finally {
    await f.cleanup();
  }
});

test('external cancellation during supervisor teardown is persisted as cancelled, never passed', async () => {
  const f = await fixture();
  const abort = new AbortController();
  const close = f.supervisor.close.bind(f.supervisor);
  f.supervisor.close = async () => {
    abort.abort(new Error('cancel during teardown'));
    return close();
  };
  try {
    const report = await runPackagedScenario({ ...f, signal: abort.signal, scenario: async () => ({ status: 'passed' }) });
    expect(report.status).toBe('cancelled');
    const saved = JSON.parse(await readFile(path.join(f.environment.paths.artifacts, 'packaged-report.json'), 'utf8'));
    expect(saved.status).toBe('cancelled');
    expect(saved.cleanup.status).toBe('exit-confirmed');
  } finally {
    await f.cleanup();
  }
});

// Failed-owned-launch recovery contracts; all lifecycle mocks remain explicitly synthetic.

test('owned SIGKILL after first ready permits one strict same-root build-verified recovery', async () => {
  const f = await fixture({ failedLaunchSignal: 'SIGKILL' } as any);
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow('Packaged app exited');
        const next = await context.restartApp({ recoverFailedLaunch: true });
        expect(next.endpoint).toBe(context.endpoint);
        await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow('No owned interrupted launch');
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.counts().spawns).toBe(3);
    expect(report.restartPhases.some((p) => p.phase === 'failed' && p.recoverableOwnedLaunch === true)).toBe(true);
    expect(report.cleanup.remaining).toBe(0);
  } finally {
    await f.cleanup();
  }
});
test('normal SIGTERM launch failure cannot use owned SIGKILL recovery', async () => {
  const f = await fixture({ failedLaunchSignal: 'SIGTERM' } as any);
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow('Packaged app exited');
        await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow('No owned interrupted launch');
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.counts().spawns).toBe(2);
  } finally {
    await f.cleanup();
  }
});

test('failed launch consumes total nine-spawn allowance; recovery never grants a tenth launch', async () => {
  const f = await fixture({ failedLaunchSignal: 'SIGKILL' } as any);
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow();
        await context.restartApp({ recoverFailedLaunch: true });
        for (let n = 0; n < 6; n++) await context.restartApp();
        await expect(context.restartApp()).rejects.toThrow('Eight internal restarts');
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.counts().spawns).toBe(9);
    expect(report.launchAttempts).toBe(9);
  } finally {
    await f.cleanup();
  }
});
test('failed first boot cannot acquire recovery authority', async () => {
  const f = await fixture({ failureSignals: { 1: 'SIGKILL' } } as any);
  let called = false;
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async () => {
        called = true;
        return { status: 'passed' };
      },
    });
    expect(called).toBe(false);
    expect(report.status).not.toBe('quality-passed-performance-inconclusive');
    expect(f.counts().spawns).toBe(1);
  } finally {
    await f.cleanup();
  }
});
test('one recovery authorization cannot be reused after another killed launch', async () => {
  const f = await fixture({ failureSignals: { 2: 'SIGKILL', 4: 'SIGKILL' } } as any);
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow();
        await context.restartApp({ recoverFailedLaunch: true });
        await expect(context.restartApp()).rejects.toThrow();
        await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow('No owned interrupted launch');
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(f.counts().spawns).toBe(4);
  } finally {
    await f.cleanup();
  }
});
test('unconfirmed owned stop cannot be recovered as a killed launch', async () => {
  const f = await fixture({ stopFails: true } as any);
  try {
    await runPackagedScenario({
      ...f,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow();
        await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow('No owned interrupted launch');
        expect(f.counts().spawns).toBe(1);
        return { status: 'passed' };
      },
    });
  } finally {
    await f.cleanup();
  }
});
for (const changed of ['root', 'env', 'source', 'bundle'])
  test('recovery retains fixed build/environment guard: ' + changed, async () => {
    const f = await fixture({ failedLaunchSignal: 'SIGKILL' } as any);
    try {
      const report = await runPackagedScenario({
        ...f,
        scenario: async (context) => {
          await expect(context.restartApp()).rejects.toThrow();
          if (changed === 'root') f.environment.root += '-changed';
          if (changed === 'env') f.environment.env.HOME += '-changed';
          if (changed === 'source') await writeFile(path.join(f.workspaceRoot, DEFAULT_ENDPOINT_SOURCES[0]), 'changed source');
          if (changed === 'bundle') await writeFile(f.files.server, 'changed bundle');
          await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow();
          expect(f.counts().spawns).toBe(2);
          return { status: 'passed' };
        },
      });
      expect(report.launchAttempts).toBe(2);
    } finally {
      await f.cleanup();
    }
  });
test('aborted run never recovers a killed launch', async () => {
  const f = await fixture({ failedLaunchSignal: 'SIGKILL' } as any),
    abort = new AbortController();
  try {
    const report = await runPackagedScenario({
      ...f,
      signal: abort.signal,
      scenario: async (context) => {
        await expect(context.restartApp()).rejects.toThrow();
        abort.abort(Error('STOP_RECOVERY'));
        await expect(context.restartApp({ recoverFailedLaunch: true })).rejects.toThrow();
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('cancelled');
    expect(f.counts().spawns).toBe(2);
  } finally {
    await f.cleanup();
  }
});

test('attachment observes killed owned child while connector is hung and disposes late connection', async () => {
  const child = { exitCode: null, signalCode: null as string | null },
    abort = new AbortController();
  let resolve: any,
    closed = 0;
  const pending = awaitOwnedLaunchOperation({
    child,
    signal: abort.signal,
    timeoutMs: 1000,
    operation: () =>
      new Promise((r) => {
        resolve = r;
      }),
    onLateResult: async (browser: any) => browser.close(),
  });
  setTimeout(() => {
    child.signalCode = 'SIGKILL';
  }, 10);
  await expect(pending).rejects.toThrow('Packaged app exited during attachment');
  resolve({
    close: async () => {
      closed++;
    },
  });
  await new Promise((r) => setTimeout(r, 0));
  expect(closed).toBe(1);
  expect(abort.signal.aborted).toBe(false);
});
test('attachment deadline is local and late rejection is observed', async () => {
  const abort = new AbortController();
  let reject: any;
  await expect(
    awaitOwnedLaunchOperation({
      child: { exitCode: null, signalCode: null },
      signal: abort.signal,
      timeoutMs: 20,
      operation: () =>
        new Promise((_, j) => {
          reject = j;
        }),
    }),
  ).rejects.toThrow('PACKAGED_ATTACH_OPERATION_DEADLINE');
  reject(Error('lateconnect'));
  await new Promise((r) => setTimeout(r, 0));
  expect(abort.signal.aborted).toBe(false);
});
test('owned launch killed during pending CDP can recover the same database without aborting run', async () => {
  const f = await fixture();
  const spawn = f.supervisor.spawn;
  let killed: any,
    closed = 0;
  f.supervisor.spawn = async (...args: any[]) => {
    const child = await (spawn as any)(...args);
    if (f.counts().spawns === 2) killed = child;
    return child;
  };
  const connect = f.connectBrowser;
  let resolve: any;
  f.connectBrowser = async () => {
    if (f.counts().spawns === 2) {
      setTimeout(() => {
        killed.signalCode = 'SIGKILL';
      }, 10);
      return new Promise((r) => {
        resolve = r;
      });
    }
    return connect();
  };
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await expect(context.restartApp()).rejects.toThrow('Packaged app exited');
        resolve({
          close: async () => {
            closed++;
          },
        });
        await context.restartApp({ recoverFailedLaunch: true });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
    expect(report.launchAttempts).toBe(3);
    expect(closed).toBe(1);
    expect(await readFile(f.environment.env.LILKA_DATABASE_PATH, 'utf8')).toBe('private durable marker');
  } finally {
    await f.cleanup();
  }
});
test('owned launch killed with connected browser but no page fails promptly', async () => {
  const f = await fixture();
  const spawn = f.supervisor.spawn;
  let killed: any;
  f.supervisor.spawn = async (...args: any[]) => {
    const child = await (spawn as any)(...args);
    if (f.counts().spawns === 2) killed = child;
    return child;
  };
  const connect = f.connectBrowser;
  f.connectBrowser = async () => {
    if (f.counts().spawns === 2) {
      setTimeout(() => {
        killed.signalCode = 'SIGKILL';
      }, 10);
      return { contexts: () => [], close: async () => {} } as any;
    }
    return connect();
  };
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await expect(context.restartApp()).rejects.toThrow('Packaged app exited before page');
        await context.restartApp({ recoverFailedLaunch: true });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('quality-passed-performance-inconclusive');
  } finally {
    await f.cleanup();
  }
});

test('late connector disposal retains barrier until actual close settles and records rejection', async () => {
  const tracker = createAttachmentDisposalTracker();
  let resolveConnector: any, releaseClose: any;
  const connector = new Promise((r) => {
    resolveConnector = r;
  });
  tracker.track(
    connector,
    () =>
      new Promise((_, reject) => {
        releaseClose = reject;
      }),
  );
  resolveConnector({});
  await new Promise((r) => setTimeout(r, 0));
  let settled = false;
  const barrier = tracker.settle(1000).then((value) => {
    settled = true;
    return value;
  });
  await new Promise((r) => setTimeout(r, 10));
  expect(settled).toBe(false);
  releaseClose(Error('unbounded private payload not retained'));
  const result = await barrier;
  expect(result.status).toBe('unverified-or-failed');
  expect(result.failed).toBe(1);
  expect(JSON.stringify(result)).not.toContain('private payload');
  expect(result.records[0].error).toBe('LATE_CDP_CLOSE_FAILED');
});
test('unresolved late connector or close deadline never claims disposal confirmed', async () => {
  for (const kind of ['connector', 'close']) {
    const tracker = createAttachmentDisposalTracker();
    tracker.track(kind === 'connector' ? new Promise(() => {}) : Promise.resolve({}), () => new Promise(() => {}));
    const result = await tracker.settle(10);
    expect(result.status).toBe('unverified-or-failed');
    expect(result.pending).toBe(1);
    expect(result.closed).toBe(0);
  }
});
test('late browser close failure overrides quality acceptance but always closes owned supervisor', async () => {
  const f = await fixture();
  const spawn = f.supervisor.spawn;
  let killed: any, resolve: any;
  f.supervisor.spawn = async (...args: any[]) => {
    const child = await (spawn as any)(...args);
    if (f.counts().spawns === 2) killed = child;
    return child;
  };
  const connect = f.connectBrowser;
  f.connectBrowser = async () => {
    if (f.counts().spawns === 2) {
      setTimeout(() => {
        killed.signalCode = 'SIGKILL';
      }, 10);
      return new Promise((r) => {
        resolve = r;
      });
    }
    return connect();
  };
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await expect(context.restartApp()).rejects.toThrow('Packaged app exited');
        resolve({
          close: async () => {
            throw Error('privateclosepayload');
          },
        });
        await context.restartApp({ recoverFailedLaunch: true });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('failed');
    expect(report.attachmentDisposals.failed).toBe(1);
    expect(report.cleanup.remaining).toBe(0);
    expect(f.counts().closes).toBe(1);
    expect(JSON.stringify(report.attachmentDisposals)).not.toContain('privateclosepayload');
  } finally {
    await f.cleanup();
  }
});
test('pending late close times out final acceptance while owned cleanup remains confirmed', async () => {
  const f = await fixture();
  const spawn = f.supervisor.spawn;
  let killed: any, resolve: any, release: any;
  f.supervisor.spawn = async (...args: any[]) => {
    const child = await (spawn as any)(...args);
    if (f.counts().spawns === 2) killed = child;
    return child;
  };
  const connect = f.connectBrowser;
  f.connectBrowser = async () => {
    if (f.counts().spawns === 2) {
      setTimeout(() => {
        killed.signalCode = 'SIGKILL';
      }, 10);
      return new Promise((r) => {
        resolve = r;
      });
    }
    return connect();
  };
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async (context: any) => {
        await expect(context.restartApp()).rejects.toThrow();
        resolve({
          close: () =>
            new Promise((r) => {
              release = r;
            }),
        });
        await context.restartApp({ recoverFailedLaunch: true });
        return { status: 'passed' };
      },
    });
    expect(report.status).toBe('failed');
    expect(report.attachmentDisposals.pending).toBe(1);
    expect(report.cleanup.remaining).toBe(0);
    release();
  } finally {
    await f.cleanup();
  }
});

test('aborted guard racing same-turn fulfilled connector still owns and disposes discarded browser', async () => {
  const abort = new AbortController(),
    tracker = createAttachmentDisposalTracker();
  let resolve: any,
    closed = 0;
  const pending = awaitOwnedLaunchOperation({
    child: { exitCode: null, signalCode: null },
    signal: abort.signal,
    timeoutMs: 1000,
    operation: () =>
      new Promise((r) => {
        resolve = r;
      }),
    onLateResult: async (value: any) => value.close(),
    disposalTracker: tracker,
  });
  await Promise.resolve();
  abort.signal.addEventListener(
    'abort',
    () =>
      resolve({
        close: async () => {
          closed++;
        },
      }),
    { once: true },
  );
  abort.abort(Error('same-turn-abort'));
  await expect(pending).rejects.toThrow('same-turn-abort');
  const result = await tracker.settle(100);
  expect(result.tracked).toBe(1);
  expect(result.closed).toBe(1);
  expect(result.status).toBe('settled');
  expect(closed).toBe(1);
});
test('live owned child with hung connector fails once at local deadline without another abandoned attempt', async () => {
  const f = await fixture();
  let connections = 0,
    called = false;
  f.connectBrowser = async () => {
    connections++;
    return new Promise(() => {});
  };
  try {
    const report = await runPackagedScenario({
      ...f,
      scenario: async () => {
        called = true;
        return { status: 'passed' };
      },
    });
    expect(called).toBe(false);
    expect(report.status).not.toBe('quality-passed-performance-inconclusive');
    expect(report.error.message).toBe('PACKAGED_ATTACH_OPERATION_DEADLINE');
    expect(connections).toBe(1);
    expect(report.launchAttempts).toBe(1);
    expect(report.attachmentDisposals.tracked).toBe(1);
    expect(report.attachmentDisposals.pending).toBe(1);
    expect(report.attachmentDisposals.overflow).toBe(false);
    expect(report.cleanup.remaining).toBe(0);
    expect(f.counts().closes).toBe(1);
  } finally {
    await f.cleanup();
  }
});
