import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as bunPty from 'bun-pty';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '@/server/lilka/terminal/domain/services/terminal.service';

let ptyDataHandlers: Array<(data: string) => void> = [];
const ptyResize = mock();

mock.module('bun-pty', () => {
  return {
    spawn: mock().mockImplementation(() => ({
      pid: 1234,
      onData: mock().mockImplementation((handler: (data: string) => void) => {
        ptyDataHandlers.push(handler);
        return { dispose: mock() };
      }),
      onExit: mock().mockReturnValue({ dispose: mock() }),
      write: mock(),
      resize: ptyResize,
      kill: mock(),
    })),
  };
});

describe('TerminalService', () => {
  let terminalService: TerminalService;
  let mockLogger: PinoLogger;

  beforeEach(() => {
    mockLogger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;

    // @ts-expect-error - mock reset
    bunPty.spawn.mockClear();
    ptyResize.mockClear();
    ptyDataHandlers = [];

    terminalService = new TerminalService(mockLogger);
  });

  test('should create a terminal session correctly', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(sessionInfo).toBeDefined();
    expect(sessionInfo.cols).toBe(80);
    expect(sessionInfo.rows).toBe(24);
    expect(sessionInfo.cwd).toBe('/tmp');
    expect(sessionInfo.pid).toBe(1234);

    expect(bunPty.spawn).toHaveBeenCalledTimes(1);
    const callArgs = (bunPty.spawn as any).mock.calls[0];
    expect(callArgs[0]).toBe(process.env.SHELL || '/bin/zsh');
    expect(callArgs[2].cols).toBe(80);
    expect(callArgs[2].cwd).toBe('/tmp');
  });

  test('should resize an existing terminal session', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    terminalService.resize(sessionInfo.id, { cols: 80, rows: 24 });
    expect(ptyResize).not.toHaveBeenCalled();

    terminalService.resize(sessionInfo.id, { cols: 100, rows: 30 });
    terminalService.resize(sessionInfo.id, { cols: 100, rows: 30 });

    const session = terminalService.get(sessionInfo.id);
    expect(session?.cols).toBe(100);
    expect(session?.rows).toBe(30);
    expect(ptyResize).toHaveBeenCalledTimes(1);
  });

  test('should delete session on destroy', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(terminalService.list().length).toBe(1);
    terminalService.destroy(sessionInfo.id);
    expect(terminalService.list().length).toBe(0);
    expect(terminalService.get(sessionInfo.id)).toBeUndefined();
  });

  test('should notify output listeners before destroying a session', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const received: string[] = [];

    terminalService.onData(sessionInfo.id, (data) => received.push(data));
    terminalService.destroy(sessionInfo.id);

    expect(received.at(-1)).toContain('[terminal terminated]');
  });

  test('should throw error when writing to an invalid session', () => {
    expect(() => {
      terminalService.write('invalid-id', 'echo test');
    }).toThrow('Terminal session invalid-id not found');
  });

  test('should replay buffered terminal output to late subscribers', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const received: string[] = [];

    ptyDataHandlers[0]?.('first chunk');
    ptyDataHandlers[0]?.('second chunk');

    terminalService.onData(sessionInfo.id, (data) => received.push(data), { replay: true });

    expect(received).toEqual(['first chunk', 'second chunk']);
  });

  test('should stream terminal session snapshots when sessions change', async () => {
    const snapshots = terminalService.subscribeSessions();

    const initial = await snapshots.next();
    expect(initial.value).toEqual([]);

    const createdSnapshot = snapshots.next();
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const created = await nextSnapshot(createdSnapshot);
    const createdSessions = created.value as Array<{ id: string }>;
    expect(createdSessions.map((session) => session.id)).toEqual([sessionInfo.id]);

    const destroyedSnapshot = snapshots.next();
    terminalService.destroy(sessionInfo.id);
    const destroyed = await nextSnapshot(destroyedSnapshot);
    expect(destroyed.value).toEqual([]);

    await snapshots.return(undefined);
  });
});

async function nextSnapshot<T>(promise: Promise<IteratorResult<T>>): Promise<IteratorResult<T>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<IteratorResult<T>>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Timed out waiting for terminal session snapshot')), 100);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
