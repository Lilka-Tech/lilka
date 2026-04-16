import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '@/server/lilka/terminal/domain/services/terminal.service';
import * as bunPty from 'bun-pty';

mock.module('bun-pty', () => {
  return {
    spawn: mock().mockImplementation(() => ({
      pid: 1234,
      onData: mock().mockReturnValue({ dispose: mock() }),
      onExit: mock().mockReturnValue({ dispose: mock() }),
      write: mock(),
      resize: mock(),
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
    
    // @ts-ignore - mock reset
    bunPty.spawn.mockClear();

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
    
    terminalService.resize(sessionInfo.id, { cols: 100, rows: 30 });
    
    const session = terminalService.get(sessionInfo.id);
    expect(session?.cols).toBe(100);
    expect(session?.rows).toBe(30);
  });

  test('should delete session on destroy', () => {
    const sessionInfo = terminalService.create({ cols: 80, rows: 24, cwd: '/tmp' });
    
    expect(terminalService.list().length).toBe(1);
    terminalService.destroy(sessionInfo.id);
    expect(terminalService.list().length).toBe(0);
    expect(terminalService.get(sessionInfo.id)).toBeUndefined();
  });
  
  test('should throw error when writing to an invalid session', () => {
    expect(() => {
        terminalService.write('invalid-id', 'echo test');
    }).toThrow('Terminal session invalid-id not found');
  });
});
