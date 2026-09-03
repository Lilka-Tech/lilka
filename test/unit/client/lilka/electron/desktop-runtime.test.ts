import { describe, expect, it } from 'bun:test';
import path from 'node:path';
import { isCompatibleDesktopHealth, resolveDesktopRuntimePaths, startDesktopRuntime } from '@/client/lilka/electron/desktop-runtime';

const healthy = {
  product: 'lilka' as const,
  runtime: 'desktop' as const,
  version: '1.2.3',
  database: 'ready' as const,
};

describe('desktop runtime lifecycle', () => {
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
