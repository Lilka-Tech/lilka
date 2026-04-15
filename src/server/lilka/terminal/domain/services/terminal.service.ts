import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';
import { PinoLogger } from 'nestjs-pino';

interface ManagedSession {
  meta: TerminalSession;
  process: ChildProcess;
  listeners: Array<(data: string) => void>;
}

// tsconfig is NodeNext/CJS (no "type": "module" in package.json), so __dirname is available.
const PTY_BRIDGE_PATH = resolve(__dirname, 'pty-bridge.py');

/**
 * Terminal service backed by a Python PTY bridge.
 *
 * We delegate the actual PTY work to a Python helper (`pty-bridge.py`) spawned
 * as a subprocess and bridged via stdio. This sidesteps two unrelated problems:
 *
 *  1. node-pty is broken under Bun on macOS — the PTY master fd becomes EBADF
 *     immediately after `pty.spawn`, so resize fails and the child receives
 *     SIGHUP. Python's `pty.fork()` is unaffected.
 *  2. Plain `child_process` with pipes (no PTY) makes interactive shells
 *     misbehave: zsh detects the pipe, disables local echo, doesn't redraw
 *     the prompt after commands, and doesn't translate `\r` (what xterm sends
 *     on Enter) into a line terminator.
 *
 * Layout:
 *   stdin  (fd 0) — bytes from the user's keyboard, written into the PTY
 *   stdout (fd 1) — bytes from the PTY, forwarded back to the user
 *   stderr (fd 2) — Python diagnostics
 *   fd 3          — newline-delimited JSON control channel for resize, etc.
 */
@Injectable()
export class TerminalService {
  private sessions = new Map<string, ManagedSession>();

  constructor(
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TerminalService.name);}

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';

    const proc = spawn('python3', [PTY_BRIDGE_PATH], {
      cwd: options.cwd,
      env: {
        ...process.env,
        PTY_COLS: String(options.cols),
        PTY_ROWS: String(options.rows),
        PTY_SHELL: shell,
        PTY_CWD: options.cwd,
        TERM: 'xterm-256color',
      },
      // 4 slots: stdin, stdout, stderr, control. fd 3 carries resize messages.
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: proc.pid ?? -1,
        cols: options.cols,
        rows: options.rows,
        cwd: options.cwd,
        createdAt: new Date(),
      },
      process: proc,
      listeners: [],
    };

    const broadcast = (data: Buffer | string) => {
      const text = typeof data === 'string' ? data : data.toString('utf-8');
      for (const listener of managed.listeners) {
        try {
          listener(text);
        } catch (e) {
          this.logger.error('Terminal listener threw', e);
        }
      }
    };

    proc.stdout?.on('data', broadcast);

    // Forward Python diagnostics so silent failures (e.g., shell not found)
    // are surfaced to the user instead of looking like a dead terminal.
    proc.stderr?.on('data', (data: Buffer) => {
      const text = data.toString('utf-8');
      if (text.trim().length === 0) return;
      broadcast(`\r\n\x1b[31m[pty] ${text.replace(/\n+$/, '')}\x1b[0m\r\n`);
    });

    proc.on('exit', (code, signal) => {
      const msg = `\r\n\x1b[33m[process exited code=${code} signal=${signal}]\x1b[0m\r\n`;
      for (const listener of managed.listeners) {
        try {
          listener(msg);
        } catch (e) {
          this.logger.error('Terminal listener threw on exit', e);
        }
      }
      this.sessions.delete(id);
    });

    proc.on('error', (err) => {
      const msg = `\r\n\x1b[31m[spawn error: ${err.message}]\x1b[0m\r\n`;
      for (const listener of managed.listeners) {
        try {
          listener(msg);
        } catch (e) {
          this.logger.error('Terminal listener threw on spawn error', e);
        }
      }
    });

    this.sessions.set(id, managed);
    this.logger.info(`Created terminal session ${id} (pid ${managed.meta.pid})`);
    return managed.meta;
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.stdin?.write(data);
  }

  resize(sessionId: string, size: TerminalResize): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
    // Control channel is fd 3 in the stdio array (index 3 in stdio[]).
    const control = session.process.stdio[3];
    if (control && typeof (control as NodeJS.WritableStream).write === 'function') {
      (control as NodeJS.WritableStream).write(
        `${JSON.stringify({ type: 'resize', cols: size.cols, rows: size.rows })}\n`,
      );
    }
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
      session.process.kill('SIGTERM');
    } catch {
      // already dead
    }
    const proc = session.process;
    setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // already gone
      }
    }, 2000);
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }
}
