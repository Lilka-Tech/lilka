import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';

const testHome = mkdtempSync(join(tmpdir(), 'lilka-acp-install-'));
const testDataRoot = join(testHome, '.config', 'lilkatech', 'lilka');
const originalLilkaDataDirectory = process.env.LILKA_DATA_DIR;

const homedirMock = mock(() => testHome);

mock.module('node:os', () => ({
  homedir: homedirMock,
}));

const spawnSyncMock = mock((_command: string, _args: readonly string[]) => ({
  status: 0,
  stderr: '',
  stdout: '',
  error: undefined as undefined,
}));

const spawnMock = mock((command: string, args: readonly string[]) => {
  const child = new EventEmitter() as EventEmitter & { stderr: EventEmitter };
  child.stderr = new EventEmitter();
  if (command === 'curl') {
    const outputIndex = args.indexOf('--output');
    const destination = args[outputIndex + 1] as string;
    queueMicrotask(() => {
      writeFileSync(destination, fixtureBytes);
      child.emit('close', 0);
    });
  }
  return child;
});

mock.module('node:child_process', () => ({
  spawn: spawnMock,
  spawnSync: spawnSyncMock,
}));

const { AcpInstallService } = require('@/server/lilka/acps/domain/services/acp-install.service') as {
  AcpInstallService: new (
    logger: unknown,
  ) => {
    getInstallRoot: (registryId: string) => string;
    removeInstall: (registryId: string) => Promise<void>;
    removeInstallAtomically: <T>(registryId: string, commit: () => Promise<T>) => Promise<T>;
    installBinary: (
      registryId: string,
      platformSpec: {
        archive: string;
        cmd: string;
        args?: string[];
        sha256: string;
        env?: Record<string, string>;
      },
    ) => Promise<{ command: string; args: string[]; envData: Record<string, string> }>;
  };
};

const fixtureBytes = Buffer.from('lilka-acp-binary-fixture');
const fixtureSha256 = createHash('sha256').update(fixtureBytes).digest('hex');

function mockSuccessfulExtraction(cmd: string): void {
  spawnSyncMock.mockImplementation((command: string, args: readonly string[]) => {
    let installRoot = '';

    if (command === 'unzip') {
      installRoot = args[3] as string;
    } else if (command === 'tar') {
      installRoot = args[3] as string;
    } else if (command === 'powershell') {
      const commandArg = args[2] as string;
      const match = commandArg.match(/-DestinationPath '([^']+)'/);
      installRoot = match?.[1]?.replace(/''/g, "'") ?? '';
    }

    if (installRoot) {
      const commandPath = join(installRoot, cmd);
      mkdirSync(join(commandPath, '..'), { recursive: true });
      writeFileSync(commandPath, '');
    }

    return { status: 0, stderr: '', stdout: '' };
  });
}

async function createService(): Promise<InstanceType<typeof AcpInstallService>> {
  const moduleRef = await Test.createTestingModule({
    imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent' } })],
    providers: [AcpInstallService],
  }).compile();

  return moduleRef.get(AcpInstallService);
}

describe('AcpInstallService', () => {
  let originalFetch: typeof fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    spawnSyncMock.mockClear();
    process.env.LILKA_DATA_DIR = testDataRoot;
    rmSync(testDataRoot, { recursive: true, force: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    spawnMock.mockClear();
    if (originalLilkaDataDirectory === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = originalLilkaDataDirectory;
  });

  it('rejects traversal and symlink roots before touching external files', async () => {
    const service = await createService();
    for (const id of ['../outside', '../../outside', '/tmp/outside', 'a/b', 'a\\b', '.', '..', '']) {
      expect(() => service.getInstallRoot(id)).toThrow('inválido');
    }
    const outside = join(testHome, 'outside');
    mkdirSync(join(outside, 'fixture'), { recursive: true });
    writeFileSync(join(outside, 'fixture', 'sentinel'), 'preserved');
    mkdirSync(testDataRoot, { recursive: true });
    symlinkSync(outside, join(testDataRoot, 'acp'));
    await expect(service.removeInstall('fixture')).rejects.toThrow('links simbólicos');
    expect(readFileSync(join(outside, 'fixture', 'sentinel'), 'utf8')).toBe('preserved');
    rmSync(outside, { recursive: true, force: true });
  });

  it('restores installation on commit failure and removes it only after successful commit', async () => {
    const service = await createService();
    const install = service.getInstallRoot('owned-rollback');
    mkdirSync(install, { recursive: true });
    writeFileSync(join(install, 'sentinel'), 'preserved');
    await expect(
      service.removeInstallAtomically('owned-rollback', async () => {
        expect(existsSync(install)).toBe(false);
        throw new Error('injected database commit failure');
      }),
    ).rejects.toThrow('injected database commit failure');
    expect(readFileSync(join(install, 'sentinel'), 'utf8')).toBe('preserved');
    expect(readdirSync(join(testDataRoot, 'acp'))).toEqual(['owned-rollback']);
    expect(await service.removeInstallAtomically('owned-rollback', async () => 'committed')).toBe('committed');
    expect(existsSync(install)).toBe(false);
    expect(readdirSync(join(testDataRoot, 'acp'))).toEqual([]);
  });

  it('getInstallRoot returns <data dir>/acp/<registryId>', async () => {
    const service = await createService();

    expect(service.getInstallRoot('codex-acp')).toBe(join(testDataRoot, 'acp', 'codex-acp'));
  });

  it('installBinary throws when sha256 does not match downloaded bytes', async () => {
    const service = await createService();
    globalThis.fetch = (async () => new Response(fixtureBytes, { status: 200 })) as typeof fetch;

    await expect(
      service.installBinary('codex-acp', {
        archive: 'https://example.com/releases/agent.tar.gz',
        cmd: 'bin/agent',
        sha256: 'deadbeef',
      }),
    ).rejects.toThrow('Checksum inválido');
  });

  it('installBinary installs a tar.gz archive and returns the resolved command spec', async () => {
    const service = await createService();
    mockSuccessfulExtraction('bin/agent');
    globalThis.fetch = (async () => new Response(fixtureBytes, { status: 200 })) as typeof fetch;

    const result = await service.installBinary('codex-acp', {
      archive: 'https://example.com/releases/agent.tar.gz',
      cmd: 'bin/agent',
      args: ['--serve'],
      sha256: fixtureSha256,
      env: { FOO: 'bar' },
    });

    expect(result.command).toBe(join(testDataRoot, 'acp', 'codex-acp', 'bin', 'agent'));
    expect(result.args).toEqual(['--serve']);
    expect(result.envData).toEqual({ FOO: 'bar' });
    expect(spawnSyncMock).toHaveBeenCalledWith('tar', expect.arrayContaining(['-xf', expect.any(String), '-C', expect.any(String)]), {
      stdio: 'pipe',
      encoding: 'utf8',
    });
    expect(spawnMock).toHaveBeenCalledWith('curl', expect.arrayContaining(['--output', expect.any(String), 'https://example.com/releases/agent.tar.gz']), {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
  });

  it('installs a registry binary when the upstream registry has no checksum', async () => {
    const service = await createService();
    mockSuccessfulExtraction('dist-package/cursor-agent');
    globalThis.fetch = (async () => new Response(fixtureBytes, { status: 200 })) as typeof fetch;

    const result = await service.installBinary('cursor', {
      archive: 'https://example.com/releases/cursor.tar.gz',
      cmd: 'dist-package/cursor-agent',
      args: ['acp'],
    });

    expect(result.command).toBe(join(testDataRoot, 'acp', 'cursor', 'dist-package', 'cursor-agent'));
    expect(result.args).toEqual(['acp']);
  });

  it('installBinary installs a zip archive using unzip on non-Windows platforms', async () => {
    if (process.platform === 'win32') {
      return;
    }

    const service = await createService();
    mockSuccessfulExtraction('agent.exe');
    globalThis.fetch = (async () => new Response(fixtureBytes, { status: 200 })) as typeof fetch;

    const result = await service.installBinary('kiro-cli', {
      archive: 'https://example.com/releases/agent.zip',
      cmd: 'agent.exe',
      sha256: fixtureSha256,
    });

    expect(result.command).toBe(join(testDataRoot, 'acp', 'kiro-cli', 'agent.exe'));
    expect(spawnSyncMock).toHaveBeenCalledWith('unzip', expect.arrayContaining(['-o', expect.any(String), '-d', expect.any(String)]), {
      stdio: 'pipe',
      encoding: 'utf8',
    });
  });
});
