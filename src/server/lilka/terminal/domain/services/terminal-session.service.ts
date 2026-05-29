import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalPtyContract, type TerminalPtyHandle } from '../contracts/terminal-pty.contract';
import type { TerminalOutput, TerminalResize, TerminalSession } from '../entities/terminal-session.entity';

type ManagedSession = {
  meta: TerminalSession;
  pty: TerminalPtyHandle;
  disposables: Array<{ dispose(): void }>;
  outputBuffer: string[];
  outputBufferSize: number;
};

const MAX_OUTPUT_BUFFER_SIZE = 200_000;

@Injectable()
export class TerminalSessionService {
  private sessions = new Map<string, ManagedSession>();
  private readonly sessionEmitter = new EventEmitter();
  private readonly outputEmitter = new EventEmitter();

  constructor(
    private readonly ptyContract: TerminalPtyContract,
    @InjectPinoLogger(TerminalSessionService.name)
    private readonly logger: PinoLogger,
  ) {
    this.sessionEmitter.setMaxListeners(100);
    this.outputEmitter.setMaxListeners(100);
  }

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';

    const pty = this.ptyContract.spawn({
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      shell,
      env: this.sanitizeEnv(),
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: pty.pid,
        cols: options.cols,
        rows: options.rows,
        cwd: options.cwd,
        createdAt: new Date(),
      },
      pty,
      disposables: [],
      outputBuffer: [],
      outputBufferSize: 0,
    };

    const onDataDisposable = pty.onData((data) => {
      this.appendOutput(managed, data);
      this.outputEmitter.emit(`terminal.output.${id}`, data);
    });

    const onExitDisposable = pty.onExit(({ exitCode, signal }) => {
      const msg = `\r\n\x1b[33m[process exited code=${exitCode} signal=${signal}]\x1b[0m\r\n`;
      this.appendOutput(managed, msg);
      this.outputEmitter.emit(`terminal.output.${id}`, msg);
      this.removeSession(id, managed);
    });

    managed.disposables.push(onDataDisposable, onExitDisposable);

    this.sessions.set(id, managed);
    this.publishSessions();
    this.logger.info(`Created terminal session ${id} (pid ${managed.meta.pid})`);
    return managed.meta;
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException(`Terminal session ${sessionId} not found`);
    }
    session.pty.write(data);
  }

  resize(sessionId: string, size: TerminalResize): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new NotFoundException(`Terminal session ${sessionId} not found`);
    }
    if (session.meta.cols === size.cols && session.meta.rows === size.rows) return;
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
    session.pty.resize(size.cols, size.rows);
  }

  get(sessionId: string): TerminalSession | undefined {
    return this.sessions.get(sessionId)?.meta;
  }

  list(): TerminalSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const msg = '\r\n\x1b[33m[terminal terminated]\x1b[0m\r\n';
    this.appendOutput(session, msg);
    this.outputEmitter.emit(`terminal.output.${sessionId}`, msg);

    try {
      session.pty.kill();
    } catch (err) {
      this.logger.error(`Failed to kill terminal session ${sessionId}`, err);
    }

    this.removeSession(sessionId, session);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }

  async *subscribeOutput(sessionId: string, signal?: AbortSignal, options?: { replay?: boolean }): AsyncGenerator<TerminalOutput> {
    if (!this.sessions.has(sessionId)) {
      throw new NotFoundException(`Terminal session ${sessionId} not found`);
    }

    if (options?.replay) {
      const buffered = this.sessions.get(sessionId)?.outputBuffer ?? [];
      for (const data of buffered) {
        yield { sessionId, data };
      }
    }

    const eventName = `terminal.output.${sessionId}`;
    const doneEvent = `${eventName}.done`;
    const outputIterator = on(this.outputEmitter, eventName) as AsyncIterableIterator<[string]>;
    const doneIterator = on(this.outputEmitter, doneEvent) as AsyncIterableIterator<[undefined]>;

    const abortCleanup = () => {
      outputIterator.return?.();
      doneIterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      while (true) {
        const result = await Promise.race([
          outputIterator.next().then((r) => ({ kind: 'output' as const, r })),
          doneIterator.next().then((r) => ({ kind: 'done' as const, r })),
        ]);

        if (result.kind === 'done' || (result.kind === 'output' && result.r.done)) {
          break;
        }

        yield { sessionId, data: result.r.value[0] };
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await outputIterator.return?.(undefined);
      await doneIterator.return?.(undefined);
    }
  }

  async *subscribeSessions(signal?: AbortSignal): AsyncGenerator<TerminalSession[]> {
    const iterator = on(this.sessionEmitter, 'terminal.sessions') as AsyncIterableIterator<[TerminalSession[]]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      yield this.list();
      for await (const [sessions] of iterator) {
        yield sessions;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private removeSession(sessionId: string, session: ManagedSession): void {
    if (!this.sessions.has(sessionId)) return;

    for (const d of session.disposables) {
      d.dispose();
    }
    this.sessions.delete(sessionId);
    this.outputEmitter.emit(`terminal.output.${sessionId}.done`);
    this.publishSessions();
  }

  private appendOutput(session: ManagedSession, data: string): void {
    session.outputBuffer.push(data);
    session.outputBufferSize += data.length;

    while (session.outputBufferSize > MAX_OUTPUT_BUFFER_SIZE && session.outputBuffer.length > 0) {
      const removed = session.outputBuffer.shift();
      session.outputBufferSize -= removed?.length ?? 0;
    }
  }

  private publishSessions(): void {
    this.sessionEmitter.emit('terminal.sessions', this.list());
  }

  private sanitizeEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    const sensitivePattern = /(?:SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)/i;

    for (const [key, value] of Object.entries(process.env)) {
      if (value === undefined || sensitivePattern.test(key)) continue;
      env[key] = value;
    }

    return env;
  }
}
