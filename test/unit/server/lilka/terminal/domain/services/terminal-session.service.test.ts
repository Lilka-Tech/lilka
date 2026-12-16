import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalPtyContract } from '@/server/lilka/terminal/domain/contracts/terminal-pty.contract';
import { TerminalSessionService } from '@/server/lilka/terminal/domain/services/terminal-session.service';
import { resolveUserShell } from '@/server/shared/helpers/resolve-user-shell.helper';

let ptyDataHandlers: Array<(data: string) => void> = [];
const ptyKill = mock();
const ptyResize = mock();
const ptySpawn = mock();
const ptyWrite = mock();

class MockTerminalPtyContract extends TerminalPtyContract {
  spawn = ptySpawn.mockImplementation(() => ({
    pid: 1234,
    onData: mock().mockImplementation((handler: (data: string) => void) => {
      ptyDataHandlers.push(handler);
      return { dispose: mock() };
    }),
    onExit: mock().mockReturnValue({ dispose: mock() }),
    write: ptyWrite,
    resize: ptyResize,
    kill: ptyKill,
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
    ptyKill.mockClear();
    ptyKill.mockImplementation(() => undefined);
    ptyResize.mockClear();
    ptyWrite.mockClear();
    ptyWrite.mockImplementation(() => undefined);
    ptyDataHandlers = [];

    ptyContract = new MockTerminalPtyContract();
    terminalSessionService = new TerminalSessionService(ptyContract, mockLogger);
  });

  test('should create a terminal session correctly', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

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
    // Launches the OS default shell as an interactive, profile-loading session.
    const expected = resolveUserShell();
    expect(callArgs?.shell).toBe(expected.shell);
    expect(callArgs?.args).toEqual(expected.interactiveArgs);
  });

  test('should interrupt a silent shell startup so it can draw its prompt', async () => {
    await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    await new Promise((resolve) => setTimeout(resolve, 5_150));

    expect(ptyWrite).toHaveBeenCalledWith('\x03');
  }, 10_000);

  test('should always advertise TERM=xterm-256color and COLORTERM=truecolor even when host TERM is dumb or empty', async () => {
    const previousTerm = process.env.TERM;
    try {
      process.env.TERM = 'dumb';
      await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
      expect(ptySpawn.mock.calls.at(-1)?.[0]?.env?.TERM).toBe('xterm-256color');
      expect(ptySpawn.mock.calls.at(-1)?.[0]?.env?.COLORTERM).toBe('truecolor');

      process.env.TERM = '';
      await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
      expect(ptySpawn.mock.calls.at(-1)?.[0]?.env?.TERM).toBe('xterm-256color');
    } finally {
      if (previousTerm === undefined) delete process.env.TERM;
      else process.env.TERM = previousTerm;
    }
  });

  test('should not interrupt a shell that produces startup output', async () => {
    await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    ptyDataHandlers[0]?.('ready');

    await new Promise((resolve) => setTimeout(resolve, 1_600));

    expect(ptyWrite).not.toHaveBeenCalled();
  });

  test('should enforce the active terminal session quota before spawning', async () => {
    terminalSessionService = new TerminalSessionService(ptyContract, mockLogger, { maxSessions: 1 });

    await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    await expect(terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' })).rejects.toThrow(
      'Terminal session quota exceeded: maximum 1 active sessions allowed',
    );
    expect(ptySpawn).toHaveBeenCalledTimes(1);
  });

  test('should expire sessions automatically after the configured TTL', async () => {
    terminalSessionService = new TerminalSessionService(ptyContract, mockLogger, { sessionTtlMs: 5 });
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    await new Promise((resolve) => setTimeout(resolve, 15));

    expect(terminalSessionService.get(sessionInfo.id)).toBeUndefined();
    expect(terminalSessionService.list()).toEqual([]);
    expect(ptyKill).toHaveBeenCalledTimes(1);
  });

  test('should resize an existing terminal session', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    terminalSessionService.resize(sessionInfo.id, { cols: 80, rows: 24 });
    expect(ptyResize).not.toHaveBeenCalled();

    terminalSessionService.resize(sessionInfo.id, { cols: 100, rows: 30 });
    terminalSessionService.resize(sessionInfo.id, { cols: 100, rows: 30 });

    const session = terminalSessionService.get(sessionInfo.id);
    expect(session?.cols).toBe(100);
    expect(session?.rows).toBe(30);
    expect(ptyResize).toHaveBeenCalledTimes(1);
  });

  test('should delete session on destroy', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(terminalSessionService.list().length).toBe(1);
    terminalSessionService.destroy(sessionInfo.id);
    expect(terminalSessionService.list().length).toBe(0);
    expect(terminalSessionService.get(sessionInfo.id)).toBeUndefined();
  });

  test('should throw NotFoundException when subscribing to an invalid session', async () => {
    const iter = terminalSessionService.subscribeOutput('invalid-id');
    await expect(iter.next()).rejects.toThrow(NotFoundException);
  });

  test('should omit sensitive env vars when spawning a terminal', async () => {
    const previousSecret = process.env.TEST_API_KEY;
    process.env.TEST_API_KEY = 'super-secret';

    try {
      await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
      const env = ptySpawn.mock.calls[0]?.[0]?.env as Record<string, string>;
      expect(env.TEST_API_KEY).toBeUndefined();
      if (process.env.PATH !== undefined) {
        expect(env.PATH).toBe(process.env.PATH);
      }
    } finally {
      if (previousSecret === undefined) {
        delete process.env.TEST_API_KEY;
      } else {
        process.env.TEST_API_KEY = previousSecret;
      }
    }
  });

  test('should log kill failures when destroying a session', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const pty = ptySpawn.mock.results[0]?.value as { kill: ReturnType<typeof mock> };
    pty.kill.mockImplementation(() => {
      throw new Error('kill failed');
    });

    terminalSessionService.destroy(sessionInfo.id);

    expect(mockLogger.error).toHaveBeenCalled();
  });

  test('should notify output subscribers before destroying a session', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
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

  test('should reject input larger than the configured byte limit', async () => {
    terminalSessionService = new TerminalSessionService(ptyContract, mockLogger, { maxInputBytes: 4 });
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(() => {
      terminalSessionService.write(sessionInfo.id, '12345');
    }).toThrow(PayloadTooLargeException);
    expect(ptyWrite).not.toHaveBeenCalled();
  });

  test('should throw NotFoundException when resizing an invalid session', () => {
    expect(() => {
      terminalSessionService.resize('invalid-id', { cols: 80, rows: 24 });
    }).toThrow(NotFoundException);
  });

  test('should replay buffered terminal output to late subscribers', async () => {
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });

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
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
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
    const sessionInfo = await terminalSessionService.create({ cols: 80, rows: 24, cwd: '/tmp' });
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
