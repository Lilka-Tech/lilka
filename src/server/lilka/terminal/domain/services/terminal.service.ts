import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { statSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { type IDisposable, type IExitEvent, type IPty, spawn } from 'bun-pty';
import { PinoLogger } from 'nestjs-pino';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';

type ManagedSession = {
  meta: TerminalSession;
  process: IPty;
  listeners: Array<(data: string) => void>;
  disposables: IDisposable[];
  outputBuffer: string[];
  outputBufferSize: number;
};

const MAX_OUTPUT_BUFFER_SIZE = 200_000;

@Injectable()
export class TerminalService {
  private sessions = new Map<string, ManagedSession>();
  private readonly sessionEmitter = new EventEmitter();

  constructor(private readonly logger: PinoLogger) {}

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';
    const cwd = this.resolveCwd(options.cwd);

    const proc = spawn(shell, [], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd,
      env: { ...process.env } as Record<string, string>,
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: proc.pid,
        cols: options.cols,
        rows: options.rows,
        cwd,
        createdAt: new Date(),
      },
      process: proc,
      listeners: [],
      disposables: [],
      outputBuffer: [],
      outputBufferSize: 0,
    };

    const broadcast = (data: string) => this.broadcast(managed, data, 'Terminal listener threw');

    const onDataDisposable = proc.onData(broadcast);

    const onExitDisposable = proc.onExit(({ exitCode, signal }: IExitEvent) => {
      const msg = `\r\n\x1b[33m[process exited code=${exitCode} signal=${signal}]\x1b[0m\r\n`;
      this.broadcast(managed, msg, 'Terminal listener threw on exit');
      this.sessions.delete(id);
      this.publishSessions();
    });

    managed.disposables.push(onDataDisposable, onExitDisposable);

    this.sessions.set(id, managed);
    this.publishSessions();
    this.logger.info(`Created terminal session ${id} (pid ${managed.meta.pid})`);
    return managed.meta;
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.write(data);
  }

  resize(sessionId: string, size: TerminalResize): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (session.meta.cols === size.cols && session.meta.rows === size.rows) return;
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
    session.process.resize(size.cols, size.rows);
  }

  onData(sessionId: string, callback: (data: string) => void, options?: { replay?: boolean }): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    const replay = options?.replay ? [...session.outputBuffer] : [];
    session.listeners.push(callback);
    for (const data of replay) {
      try {
        callback(data);
      } catch (e) {
        this.logger.error('Terminal replay listener threw', e);
      }
    }
  }

  offData(sessionId: string, callback: (data: string) => void): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.listeners = session.listeners.filter((l) => l !== callback);
  }

  get(sessionId: string): TerminalSession | undefined {
    return this.sessions.get(sessionId)?.meta;
  }

  list(): TerminalSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  async *subscribeSessions(): AsyncGenerator<TerminalSession[]> {
    const iterator = on(this.sessionEmitter, 'terminal.sessions') as AsyncIterableIterator<[TerminalSession[]]>;
    try {
      yield this.list();
      for await (const [sessions] of iterator) {
        yield sessions;
      }
    } finally {
      await iterator.return?.(undefined);
    }
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.broadcast(session, '\r\n\x1b[33m[terminal terminated]\x1b[0m\r\n', 'Terminal listener threw on destroy');
    try {
      session.process.kill();
    } catch {}
    for (const d of session.disposables) {
      d.dispose();
    }
    this.sessions.delete(sessionId);
    this.publishSessions();
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }

  private resolveCwd(input: string): string {
    const raw = input.trim() || process.cwd();
    const expanded = raw === '~' ? os.homedir() : raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(2)) : raw;
    const absolute = path.resolve(expanded);
    try {
      const info = statSync(absolute);
      if (info.isDirectory()) return absolute;
      if (info.isFile()) return path.dirname(absolute);
    } catch {
      this.logger.warn(`Terminal cwd does not exist, falling back to process cwd: ${absolute}`);
    }
    return process.cwd();
  }

  private appendOutput(session: ManagedSession, data: string): void {
    session.outputBuffer.push(data);
    session.outputBufferSize += data.length;

    while (session.outputBufferSize > MAX_OUTPUT_BUFFER_SIZE && session.outputBuffer.length > 0) {
      const removed = session.outputBuffer.shift();
      session.outputBufferSize -= removed?.length ?? 0;
    }
  }

  private broadcast(session: ManagedSession, data: string, errorMessage: string): void {
    this.appendOutput(session, data);
    for (const listener of session.listeners) {
      try {
        listener(data);
      } catch (e) {
        this.logger.error(errorMessage, e);
      }
    }
  }

  private publishSessions(): void {
    this.sessionEmitter.emit('terminal.sessions', this.list());
  }
}
