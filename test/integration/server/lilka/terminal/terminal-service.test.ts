import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TerminalSessionService } from '@/server/lilka/terminal/domain/services/terminal-session.service';
import { BunPtyAdapter } from '@/server/lilka/terminal/outbound/adapters/bun-pty.adapter';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('TerminalSessionService', () => {
  let service: TerminalSessionService;

  beforeEach(() => {
    service = new TerminalSessionService(new BunPtyAdapter(), createPinoLoggerMock() as any);
  });

  afterEach(() => {
    service.destroyAll();
  });

  it('should create a terminal session', async () => {
    const session = await service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    expect(session.id).toBeDefined();
    expect(session.cols).toBe(80);
    expect(session.rows).toBe(24);
  });

  it('should list active sessions', async () => {
    await service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    await service.create({ cols: 120, rows: 40, cwd: '/tmp' });
    const sessions = service.list();
    expect(sessions).toHaveLength(2);
  });

  it('should destroy a session', async () => {
    const session = await service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.destroy(session.id);
    const sessions = service.list();
    expect(sessions).toHaveLength(0);
  });

  it('should write to a terminal and receive output', async () => {
    const session = await service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const output: string[] = [];

    const iter = service.subscribeOutput(session.id);
    service.write(session.id, 'echo hello\r');

    const deadline = Date.now() + 500;
    let result = await iter.next();
    while (!result.done && Date.now() < deadline) {
      if (result.value) {
        output.push(result.value.data);
        if (output.join('').includes('hello')) break;
      }
      result = await Promise.race([
        iter.next(),
        new Promise<IteratorResult<{ sessionId: string; data: string }>>((resolve) => setTimeout(() => resolve({ done: true, value: undefined }), 50)),
      ]);
    }

    await iter.return(undefined);
    expect(output.join('')).toContain('hello');
  });

  it('should resize a terminal', async () => {
    const session = await service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.resize(session.id, { cols: 120, rows: 40 });
    const updated = service.get(session.id);
    expect(updated?.cols).toBe(120);
    expect(updated?.rows).toBe(40);
  });

  it.skipIf(process.platform !== 'darwin')('emits interactive shell output on macOS', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-terminal-pty-'));
    const interactiveService = new TerminalSessionService(new BunPtyAdapter(), createPinoLoggerMock() as any);

    const previousShell = process.env.LILKA_TERMINAL_SHELL;
    process.env.LILKA_TERMINAL_SHELL = '/bin/zsh';
    try {
      const session = await interactiveService.create({ cols: 80, rows: 24, cwd: workspace, sandboxRoot: workspace, env: { ZDOTDIR: workspace } });
      const output: string[] = [];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2_000);
      const iter = interactiveService.subscribeOutput(session.id, controller.signal, { replay: true });
      const received = (async () => {
        for await (const event of iter) {
          output.push(event.data);
          if (output.join('').includes('lilka-pty-ready')) break;
        }
      })();
      // Explicit output avoids depending on the user's interactive prompt configuration.
      interactiveService.write(session.id, "printf 'lilka-pty-%s\\n' ready\r");
      try {
        await received;
        expect(output.join('')).toContain('lilka-pty-ready');
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    } finally {
      interactiveService.destroyAll();
      if (previousShell === undefined) delete process.env.LILKA_TERMINAL_SHELL;
      else process.env.LILKA_TERMINAL_SHELL = previousShell;
    }
  });
});
