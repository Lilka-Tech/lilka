import { describe, expect, it, mock } from 'bun:test';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  isCompatibleDesktopHealth,
  resolveDesktopPlatformApiOrigin,
  resolveDesktopRuntimePaths,
  startDesktopRuntime,
} from '@/client/lilka/electron/desktop-runtime';

const healthy = {
  product: 'lilka' as const,
  runtime: 'desktop' as const,
  version: '1.2.3',
  database: 'ready' as const,
};

describe('desktop runtime lifecycle', () => {
  it('selects official packaged and local development origins, preserving valid explicit overrides', () => {
    expect(resolveDesktopPlatformApiOrigin(true, '')).toBe('https://api.lilka.tech');
    expect(resolveDesktopPlatformApiOrigin(false, '')).toBe('http://127.0.0.1:3001');
    expect(resolveDesktopPlatformApiOrigin(true, ' https://staging.example.test/ ')).toBe('https://staging.example.test');
    expect(resolveDesktopPlatformApiOrigin(true, 'http://127.0.0.1:3101')).toBe('http://127.0.0.1:3101');
    for (const origin of [
      'invalid',
      'http://remote.example',
      'https://user:secret@example.test',
      'file:///tmp/api',
      'https://example.test/path',
      'https://example.test/?token=x',
    ]) {
      expect(() => resolveDesktopPlatformApiOrigin(true, origin)).toThrow('Invalid platform origin');
    }
  });

  it('resolves packaged paths for each supported platform', () => {
    expect(resolveDesktopRuntimePaths('/resources', 'darwin', 'arm64')).toEqual({
      root: path.join('/resources', 'runtime'),
      executable: path.join('/resources', 'runtime/bin/bun'),
      serverEntry: path.join('/resources', 'runtime/server/main.js'),
      ptyLibrary: path.join('/resources', 'runtime/native/librust_pty_arm64.dylib'),
    });
    expect(resolveDesktopRuntimePaths('C:\\resources', 'win32', 'x64').executable).toEndWith(path.join('runtime', 'bin', 'bun.exe'));
    expect(resolveDesktopRuntimePaths('/resources', 'linux', 'x64').ptyLibrary).toEndWith('librust_pty.so');
  });

  it('accepts only the expected product, runtime, version, and ready database', () => {
    expect(isCompatibleDesktopHealth(healthy, '1.2.3')).toBe(true);
    expect(isCompatibleDesktopHealth({ ...healthy, runtime: 'development' }, '1.2.3')).toBe(false);
    expect(isCompatibleDesktopHealth({ ...healthy, database: 'starting' }, '1.2.3')).toBe(false);
    expect(isCompatibleDesktopHealth(healthy, '2.0.0')).toBe(false);
  });

  it('reuses a compatible Lilka without claiming ownership', async () => {
    const controller = await startDesktopRuntime({
      resourcesPath: '/unused',
      userDataPath: '/unused',
      logsPath: '/unused',
      version: '1.2.3',
      fetchImpl: (async () => Response.json(healthy)) as typeof fetch,
    });

    expect(controller.owned).toBe(false);
    expect(controller.pid).toBeNull();
    await controller.stop();
  }, 15_000);

  it('reuses a compatible scoped CLI daemon from .cli-server.json in the same userDataPath', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lilka-cli-attach-'));
    try {
      await writeFile(path.join(dir, '.cli-server.json'), JSON.stringify({ host: '127.0.0.1', port: 43210, pid: process.pid }), 'utf8');
      const controller = await startDesktopRuntime({
        resourcesPath: '/unused',
        userDataPath: dir,
        logsPath: dir,
        version: '1.2.3',
        reuseLegacyServer: false,
        fetchImpl: (async () => Response.json({ ...healthy, runtime: 'development' })) as typeof fetch,
      });

      expect(controller.owned).toBe(false);
      expect(controller.pid).toBe(process.pid);
      expect(controller.port).toBe(43210);
      expect(controller.baseUrl).toBe('http://127.0.0.1:43210');
      await controller.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('never attaches an isolated profile to the legacy server', async () => {
    const fetchImpl = mock(async () => Response.json(healthy));
    await expect(
      startDesktopRuntime({
        resourcesPath: '/unused',
        userDataPath: '/isolated',
        logsPath: '/unused',
        version: '1.2.3',
        reuseLegacyServer: false,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    ).rejects.toThrow('Runtime desktop incompleto');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('ignores an incompatible responder on the legacy port and proceeds to a dynamic port', async () => {
    // With dynamic ports, a responding-but-incompatible service on the legacy
    // fixed port no longer blocks startup. The runtime reserves a free port and
    // continues; here it only fails later because the runtime paths are fake.
    await expect(
      startDesktopRuntime({
        resourcesPath: '/unused',
        userDataPath: '/unused',
        logsPath: '/unused',
        version: '1.2.3',
        fetchImpl: (async () => new Response('not lilka', { status: 404 })) as typeof fetch,
      }),
    ).rejects.toThrow('Runtime desktop incompleto');
  });
});

describe('owned backend exit acknowledgement', () => {
  for (const alreadyExited of [true, false]) {
    it(alreadyExited ? 'does not wait again after a real SIGKILL exit' : 'waits for a living backend even when killed reports a signal was sent', async () => {
      const root = await mkdtemp(path.join(tmpdir(), 'lilka-owned-exit-'));
      let child: ChildProcess | undefined;
      let controller: Awaited<ReturnType<typeof startDesktopRuntime>> | undefined;
      try {
        const paths = resolveDesktopRuntimePaths(root);
        for (const file of [paths.executable, paths.serverEntry, paths.ptyLibrary]) {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, 'isolated runtime fixture');
        }
        let ready!: Promise<unknown>;
        controller = await startDesktopRuntime({
          resourcesPath: root,
          userDataPath: path.join(root, 'data'),
          logsPath: path.join(root, 'logs'),
          version: '1.2.3',
          packaged: true,
          reuseLegacyServer: false,
          resolvePathImpl: () => process.env.PATH ?? '',
          fetchImpl: (async () => Response.json(healthy)) as typeof fetch,
          spawnImpl: ((_executable, _args, options) => {
            expect(options?.env?.LILKA_PLATFORM_API_URL).toBe(resolveDesktopPlatformApiOrigin(true));
            expect(options?.env?.LILKA_COMPUTER_USE_PATH).toBe(
              path.join(paths.root, 'native', process.platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use'),
            );
            child = spawn(
              process.execPath,
              ['-e', "process.on('SIGTERM',()=>setTimeout(()=>process.exit(0),250));setInterval(()=>{},1000);console.log('READY');"],
              { detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
            );
            ready = once(child.stdout!, 'data');
            return child;
          }) as typeof spawn,
        });
        await ready;
        const exited = once(child!, 'exit');
        if (alreadyExited) {
          process.kill(child!.pid!, 'SIGKILL');
          await exited;
          expect(child!.signalCode).toBe('SIGKILL');
        } else {
          child!.kill('SIGTERM');
          expect(child!.killed).toBe(true);
          expect(child!.exitCode).toBeNull();
        }
        const started = Date.now();
        await controller.stop();
        controller = undefined;
        const elapsed = Date.now() - started;
        if (alreadyExited) expect(elapsed).toBeLessThan(1000);
        else {
          expect(elapsed).toBeGreaterThanOrEqual(100);
          expect(child!.exitCode).toBe(0);
        }
      } finally {
        if (controller) await controller.stop();
        if (child && child.exitCode === null && !child.signalCode) {
          const exited = once(child, 'exit');
          child.kill('SIGKILL');
          await exited;
        }
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

describe('desktop runtime database environment', () => {
  for (const mode of ['default', 'absolute', 'relative'] as const) {
    it(`creates the actual SQLite database at the ${mode} path before ready health`, async () => {
      const root = await mkdtemp(path.join(tmpdir(), 'lilka-runtime-db-'));
      const previous = process.env.LILKA_DATABASE_PATH;
      const userDataPath = path.join(root, 'data');
      const expected = mode === 'default' ? path.join(userDataPath, 'lilka.db') : path.join(root, 'volume', 'custom.db');
      let controller: Awaited<ReturnType<typeof startDesktopRuntime>> | undefined;
      try {
        if (mode === 'default') delete process.env.LILKA_DATABASE_PATH;
        else process.env.LILKA_DATABASE_PATH = mode === 'relative' ? path.relative(process.cwd(), expected) : expected;
        const paths = resolveDesktopRuntimePaths(root);
        for (const file of [paths.executable, paths.serverEntry, paths.ptyLibrary]) {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, 'fixture');
        }
        await mkdir(path.dirname(expected), { recursive: true });
        controller = await startDesktopRuntime({
          resourcesPath: root,
          userDataPath,
          logsPath: path.join(root, 'logs'),
          version: '1.2.3',
          reuseLegacyServer: false,
          resolvePathImpl: () => process.env.PATH ?? '',
          spawnImpl: ((_executable, _args, options) => {
            expect(options?.env?.LILKA_DATABASE_PATH).toBe(expected);
            expect(options?.env?.LILKA_DATA_DIR).toBe(userDataPath);
            expect(options?.cwd).toBe(userDataPath);
            return spawn(
              process.execPath,
              [
                '-e',
                "const {Database}=require('bun:sqlite');const db=new Database(process.env.LILKA_DATABASE_PATH);db.exec('CREATE TABLE runtime_path_proof(id INTEGER)');db.close();setInterval(()=>{},1000)",
              ],
              options,
            );
          }) as typeof spawn,
          fetchImpl: (async () => {
            try {
              await access(expected);
              return Response.json(healthy);
            } catch {
              return new Response('starting', { status: 503 });
            }
          }) as typeof fetch,
        });
        expect(controller.owned).toBe(true);
        const { Database } = await import('bun:sqlite');
        const db = new Database(expected, { readonly: true });
        try {
          expect(db.query("SELECT name FROM sqlite_master WHERE name='runtime_path_proof'").get()).toEqual({ name: 'runtime_path_proof' });
        } finally {
          db.close();
        }
        if (mode !== 'default') await expect(access(path.join(userDataPath, 'lilka.db'))).rejects.toThrow();
      } finally {
        await controller?.stop();
        if (previous === undefined) delete process.env.LILKA_DATABASE_PATH;
        else process.env.LILKA_DATABASE_PATH = previous;
        await rm(root, { recursive: true, force: true });
      }
    }, 15000);
  }
});
