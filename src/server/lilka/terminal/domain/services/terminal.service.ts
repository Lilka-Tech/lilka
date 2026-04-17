import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type IDisposable, type IExitEvent, type IPty, spawn } from 'bun-pty';
import { PinoLogger } from 'nestjs-pino';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';

type ManagedSession = {
  meta: TerminalSession;
  process: IPty;
  listeners: Array<(data: string) => void>;
  disposables: IDisposable[];
};

@Injectable()
export class TerminalService {
  private sessions = new Map<string, ManagedSession>();

  constructor(private readonly logger: PinoLogger) {}

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';

    const proc = spawn(shell, [], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      env: { ...process.env } as Record<string, string>,
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: proc.pid,
        cols: options.cols,
        rows: options.rows,
        cwd: options.cwd,
        createdAt: new Date(),
      },
      process: proc,
      listeners: [],
      disposables: [],
    };

    const broadcast = (data: string) => {
      for (const listener of managed.listeners) {
        try {
          listener(data);
        } catch (e) {
          this.logger.error('Terminal listener threw', e);
        }
      }
    };

    const onDataDisposable = proc.onData(broadcast);

    const onExitDisposable = proc.onExit(({ exitCode, signal }: IExitEvent) => {
      const msg = `\r\n\x1b[33m[process exited code=${exitCode} signal=${signal}]\x1b[0m\r\n`;
      for (const listener of managed.listeners) {
        try {
          listener(msg);
        } catch (e) {
          this.logger.error('Terminal listener threw on exit', e);
        }
      }
      this.sessions.delete(id);
    });

    managed.disposables.push(onDataDisposable, onExitDisposable);

    this.sessions.set(id, managed);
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
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
    session.process.resize(size.cols, size.rows);
  }

  onData(sessionId: string, callback: (data: string) => void): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.listeners.push(callback);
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

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    try {
      session.process.kill();
    } catch {
      // already dead
    }
    for (const d of session.disposables) {
      d.dispose();
    }
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }
}
