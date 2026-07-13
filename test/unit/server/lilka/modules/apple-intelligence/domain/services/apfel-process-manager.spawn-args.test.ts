import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { EventEmitter } from 'node:events';

// Regressão do bug: o comando de spawn usava o subcomando `serve` (a CLI real do
// apfel roda em modo prompt único e sai com status 0), quando deveria usar a
// flag `--serve` para de fato subir o servidor HTTP. Ver docs/planning/01-backend-startup-fixes.md.
const spawnMock = mock((_command: string, _args: readonly string[], _options?: unknown) => {
  const proc = new EventEmitter() as EventEmitter & { pid: number; unref: () => void; kill: () => void; killed: boolean };
  proc.pid = 4242;
  proc.unref = mock(() => {});
  proc.kill = mock(() => {});
  proc.killed = false;
  return proc;
});

mock.module('node:child_process', () => ({
  spawn: spawnMock,
}));

const { ApfelProcessManager } = require('@/server/lilka/apple-intelligence/domain/services/apfel-process-manager.service') as {
  ApfelProcessManager: new (logger: unknown, portFinder: unknown) => { start: () => Promise<boolean>; getBaseUrl: () => string | null; stop: () => void };
};

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelProcessManager - spawn args', () => {
  let fetchSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    spawnMock.mockClear();
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
  });

  it('spawns apfel with the --serve flag instead of the "serve" subcommand', async () => {
    fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    const mockPortFinder = { findAvailablePort: mock(() => Promise.resolve(8099)) } as any;
    const manager = new ApfelProcessManager(mockLogger, mockPortFinder);

    const result = await manager.start();

    expect(result).toBe(true);
    expect(spawnMock).toHaveBeenCalledTimes(1);

    const [command, args] = spawnMock.mock.calls[0] as [string, string[]];
    expect(command).toBe('apfel');
    expect(args).toEqual(['--serve', '--port', '8099']);
    expect(args).not.toContain('serve');
  });
});
