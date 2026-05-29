import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalPtyContract } from '@/server/lilka/terminal/domain/contracts/terminal-pty.contract';
import { TerminalSessionService } from '@/server/lilka/terminal/domain/services/terminal-session.service';

let ptyDataHandlers: Array<(data: string) => void> = [];
const ptyResize = mock();
const ptySpawn = mock();

class MockTerminalPtyContract extends TerminalPtyContract {
  spawn = ptySpawn.mockImplementation(() => ({
    pid: 1234,
    onData: mock().mockImplementation((handler: (data: string) => void) => {
      ptyDataHandlers.push(handler);
      return { dispose: mock() };
    }),
    onExit: mock().mockReturnValue({ dispose: mock() }),
    write: mock(),
    resize: ptyResize,
    kill: mock(),
  }));
}

describe('TerminalSessionService', () => {
  let terminalSessionService: TerminalSessionService;
  let mockLogger: PinoLogger;
  let ptyContract: MockTerminalPtyContract;

  beforeEach(() => {
    mockLogger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;

    ptySpawn.mockClear();
    ptyResize.mockClear();
    ptyDataHandlers = [];

    ptyContract = new MockTerminalPtyContract();
    terminalSessionService = new TerminalSessionService(ptyContract, mockLogger);
  });

  test('should create a terminal session correctly', () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(sessionInfo).toBeDefined();
    expect(sessionInfo.cols).toBe(80);
    expect(sessionInfo.rows).toBe(24);
    expect(sessionInfo.cwd).toBe('/tmp');
    expect(sessionInfo.pid).toBe(1234);

    expect(ptySpawn).toHaveBeenCalledTimes(1);
    const callArgs = ptySpawn.mock.calls[0]?.[0];
    expect(callArgs?.cols).toBe(80);
    expect(callArgs?.rows).toBe(24);
    expect(callArgs?.cwd).toBe('/tmp');
    expect(callArgs?.shell).toBe(process.env.SHELL || '/bin/zsh');
  });

  test('should resize an existing terminal session', () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    terminalSessionService.resize(sessionInfo.id, { cols: 80, rows: 24 });
    expect(ptyResize).not.toHaveBeenCalled();

    terminalSessionService.resize(sessionInfo.id, { cols: 100, rows: 30 });
    terminalSessionService.resize(sessionInfo.id, { cols: 100, rows: 30 });

    const session = terminalSessionService.get(sessionInfo.id);
    expect(session?.cols).toBe(100);
    expect(session?.rows).toBe(30);
    expect(ptyResize).toHaveBeenCalledTimes(1);
  });

  test('should delete session on destroy', () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(terminalSessionService.list().length).toBe(1);
    terminalSessionService.destroy(sessionInfo.id);
    expect(terminalSessionService.list().length).toBe(0);
    expect(terminalSessionService.get(sessionInfo.id)).toBeUndefined();
  });

  test('should throw NotFoundException when subscribing to an invalid session', async () => {
    const iter = terminalSessionService.subscribeOutput('invalid-id');
    await expect(iter.next()).rejects.toThrow(NotFoundException);
  });

  test('should omit sensitive env vars when spawning a terminal', () => {
    const previousSecret = process.env.TEST_API_KEY;
    process.env.TEST_API_KEY = 'super-secret';

    try {
      terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
      const env = ptySpawn.mock.calls[0]?.[0]?.env as Record<string, string>;
      expect(env.TEST_API_KEY).toBeUndefined();
      expect(env.PATH).toBe(process.env.PATH);
    } finally {
      if (previousSecret === undefined) {
        delete process.env.TEST_API_KEY;
      } else {
        process.env.TEST_API_KEY = previousSecret;
      }
    }
  });

  test('should log kill failures when destroying a session', async () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const pty = ptySpawn.mock.results[0]?.value as { kill: ReturnType<typeof mock> };
    pty.kill.mockImplementation(() => {
      throw new Error('kill failed');
    });

    terminalSessionService.destroy(sessionInfo.id);

    expect(mockLogger.error).toHaveBeenCalled();
  });

  test('should notify output subscribers before destroying a session', async () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const iter = terminalSessionService.subscribeOutput(sessionInfo.id);
    const nextPromise = iter.next();

    await new Promise((resolve) => setImmediate(resolve));
    terminalSessionService.destroy(sessionInfo.id);

    const result = await nextPromise;
    expect(result.done).toBe(false);
    expect(result.value?.data).toContain('[terminal terminated]');

    await iter.return(undefined);
  });

  test('should throw NotFoundException when writing to an invalid session', () => {
    expect(() => {
      terminalSessionService.write('invalid-id', 'echo test');
    }).toThrow(NotFoundException);
  });

  test('should throw NotFoundException when resizing an invalid session', () => {
    expect(() => {
      terminalSessionService.resize('invalid-id', { cols: 80, rows: 24 });
    }).toThrow(NotFoundException);
  });

  test('should replay buffered terminal output to late subscribers', async () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    ptyDataHandlers[0]?.('first chunk');
    ptyDataHandlers[0]?.('second chunk');

    const iter = terminalSessionService.subscribeOutput(sessionInfo.id, undefined, { replay: true });
    const first = await iter.next();
    const second = await iter.next();

    expect(first.done).toBe(false);
    expect(first.value).toEqual({ sessionId: sessionInfo.id, data: 'first chunk' });
    expect(second.done).toBe(false);
    expect(second.value).toEqual({ sessionId: sessionInfo.id, data: 'second chunk' });

    await iter.return(undefined);
  });

  test('subscribeOutput aborts cleanly when AbortSignal fires', async () => {
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const abortController = new AbortController();
    const subscription = terminalSessionService.subscribeOutput(sessionInfo.id, abortController.signal);
    const next = subscription.next();

    abortController.abort();
    const result = await next;

    expect(result.done).toBe(true);
  });

  test('subscribeSessions aborts cleanly with signal', async () => {
    const abortController = new AbortController();
    const subscription = terminalSessionService.subscribeSessions(abortController.signal);
    await subscription.next();
    const pending = subscription.next();

    abortController.abort();
    const result = await pending;

    expect(result.done).toBe(true);
  });

  test('should stream terminal session snapshots when sessions change', async () => {
    const snapshots = terminalSessionService.subscribeSessions();

    const initial = await snapshots.next();
    expect(initial.value).toEqual([]);

    const createdSnapshot = snapshots.next();
    const sessionInfo = terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const created = await nextSnapshot(createdSnapshot);
    const createdSessions = created.value as Array<{ id: string }>;
    expect(createdSessions.map((session) => session.id)).toEqual([sessionInfo.id]);

    const destroyedSnapshot = snapshots.next();
    terminalSessionService.destroy(sessionInfo.id);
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
