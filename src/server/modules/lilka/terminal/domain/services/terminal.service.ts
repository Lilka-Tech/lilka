import { Injectable } from '@nestjs/common';
import * as pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';

interface ManagedSession {
  meta: TerminalSession;
  process: pty.IPty;
  listeners: Array<(data: string) => void>;
}

@Injectable()
export class TerminalService {
  private sessions = new Map<string, ManagedSession>();

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';
    const proc = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      env: process.env as Record<string, string>,
    });
    const managed: ManagedSession = {
      meta: { id, pid: proc.pid, cols: options.cols, rows: options.rows, cwd: options.cwd, createdAt: new Date() },
      process: proc,
      listeners: [],
    };
    proc.onData((data) => {
      for (const listener of managed.listeners) {
        listener(data);
      }
    });
    this.sessions.set(id, managed);
    return managed.meta;
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.write(data);
  }

  resize(sessionId: string, size: TerminalResize): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.resize(size.cols, size.rows);
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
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
    session.process.kill();
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }
}
