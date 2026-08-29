import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { HttpException, HttpStatus, Inject, Injectable, NotFoundException, Optional, PayloadTooLargeException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TigGitSandboxPolicyService } from '@/server/shared/services/tig-git-sandbox-policy.service';
import { TerminalPtyContract, type TerminalPtyHandle } from '../contracts/terminal-pty.contract';
import type { TerminalOutput, TerminalResize, TerminalSession } from '../entities/terminal-session.entity';
import { mergeTerminalSessionPolicy } from '../policies/merge-terminal-session.policy';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';

type ManagedSession = {
  meta: TerminalSession;
  pty: TerminalPtyHandle;
  disposables: Array<{ dispose(): void }>;
  outputBuffer: string[];
  outputBufferSize: number;
  ttlTimer: ReturnType<typeof setTimeout>;
  idleTimer?: ReturnType<typeof setTimeout>;
  onCheckpoint?: (close: boolean) => Promise<void>;
};

const MAX_OUTPUT_BUFFER_SIZE = 200_000;

export type ShellCommandResult = {
  output: string;
  exitCode: number | null;
  signal?: number;
  timedOut: boolean;
};

@Injectable()
export class TerminalSessionService {
  private sessions = new Map<string, ManagedSession>();
  private readonly sessionEmitter = new EventEmitter();
  private readonly outputEmitter = new EventEmitter();

  constructor(
    private readonly ptyContract: TerminalPtyContract,
    @InjectPinoLogger(TerminalSessionService.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    policy?: Partial<TerminalSessionPolicy>,
    @Optional()
    private readonly tigGitSandboxPolicy?: TigGitSandboxPolicyService,
  ) {
    this.sessionEmitter.setMaxListeners(100);
    this.outputEmitter.setMaxListeners(100);
    this.policy = mergeTerminalSessionPolicy(policy);
  }

  private readonly policy: TerminalSessionPolicy;

  create(options: { id?: string; cols: number; rows: number; cwd: string; sandboxRoot?: string; deniedReadPaths?: string[]; projectId?: string; tigRootId?: string; scopeId?: string; env?: Record<string, string>; onCheckpoint?: (close: boolean) => Promise<void> }): TerminalSession {
    this.enforceSessionQuota();

    const id = options.id ?? randomUUID();
    const userShell = process.env.SHELL || '/bin/zsh';
    const sandbox = this.tigGitSandboxPolicy?.sandboxProcess(options.sandboxRoot ?? options.cwd, options.deniedReadPaths);

    const pty = this.ptyContract.spawn({
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      shell: sandbox?.shell ?? userShell,
      args: sandbox ? [...sandbox.args, userShell] : undefined,
      env: { ...this.sanitizeEnv(), ...sandbox?.env, ...options.env },
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: pty.pid,
        cols: options.cols,
        rows: options.rows,
        cwd: options.cwd,
        createdAt: new Date(),
        projectId: options.projectId ?? null,
        tigRootId: options.tigRootId ?? null,
        scopeId: options.scopeId ?? null,
        workspacePath: options.scopeId ? options.sandboxRoot ?? options.cwd : null,
        integrationStatus: options.scopeId ? 'active' : undefined,
      },
      pty,
      disposables: [],
      outputBuffer: [],
      outputBufferSize: 0,
      ttlTimer: setTimeout(() => this.expireSession(id), this.policy.sessionTtlMs),
      onCheckpoint: options.onCheckpoint,
    };
    managed.ttlTimer.unref?.();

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
    this.enforceInputLimit(data);
    session.pty.write(data);
    if (session.onCheckpoint) {
      if (session.idleTimer) clearTimeout(session.idleTimer);
      session.idleTimer = setTimeout(() => void this.checkpoint(session, false), 5_000);
      session.idleTimer.unref?.();
    }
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

  async runCommand(options: { cwd: string; command: string; timeoutMs?: number; abortSignal?: AbortSignal }): Promise<ShellCommandResult> {
    const timeoutMs = Math.min(options.timeoutMs ?? this.policy.maxShellCommandTimeoutMs, this.policy.maxShellCommandTimeoutMs);
    const userShell = process.env.SHELL || '/bin/zsh';
    const sandbox = this.tigGitSandboxPolicy?.sandboxProcess(options.cwd);
    let output = '';
    let exitCode: number | null = null;
    let signal: number | undefined;
    let timedOut = false;
    let settled = false;

    const pty = this.ptyContract.spawn({
      cols: 80,
      rows: 24,
      cwd: options.cwd,
      shell: sandbox?.shell ?? userShell,
      args: sandbox ? [...sandbox.args, userShell, '-c', options.command] : ['-c', options.command],
      env: { ...this.sanitizeEnv(), ...sandbox?.env },
    });

    const finish = (result: ShellCommandResult): ShellCommandResult => {
      if (settled) return result;
      settled = true;
      clearTimeout(timer);
      abortListener?.();
      try {
        pty.kill();
      } catch (err) {
        this.logger.error('Failed to kill ephemeral shell', err);
      }
      for (const disposable of disposables) {
        disposable.dispose();
      }
      return result;
    };

    const disposables = [
      pty.onData((data) => {
        output += data;
        if (output.length > MAX_OUTPUT_BUFFER_SIZE) {
          output = output.slice(-MAX_OUTPUT_BUFFER_SIZE);
        }
      }),
      pty.onExit((event) => {
        exitCode = event.exitCode;
        signal = event.signal;
        resolveWait?.();
      }),
    ];

    let resolveWait: (() => void) | undefined;
    const exitPromise = new Promise<void>((resolve) => {
      resolveWait = resolve;
    });

    const timer = setTimeout(() => {
      timedOut = true;
      resolveWait?.();
    }, timeoutMs);

    const abortListener = options.abortSignal
      ? () => {
          timedOut = true;
          resolveWait?.();
        }
      : undefined;
    if (abortListener) {
      options.abortSignal?.addEventListener('abort', abortListener, { once: true });
    }

    this.logger.info(`Running ephemeral shell command in ${options.cwd}`);
    await exitPromise;
    return finish({ output, exitCode, signal, timedOut });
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

    clearTimeout(session.ttlTimer);
    if (session.idleTimer) clearTimeout(session.idleTimer);
    for (const d of session.disposables) {
      d.dispose();
    }
    this.sessions.delete(sessionId);
    void this.checkpoint(session, true);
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

  private async checkpoint(session: ManagedSession, close: boolean): Promise<void> {
    if (!session.onCheckpoint) return;
    try {
      await session.onCheckpoint(close);
      session.meta.integrationStatus = close ? 'integrated' : 'active';
    } catch {
      session.meta.integrationStatus = 'failed';
    }
  }

  private publishSessions(): void {
    this.sessionEmitter.emit('terminal.sessions', this.list());
  }

  private expireSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const msg = `\r\n\x1b[33m[terminal session expired after ${this.policy.sessionTtlMs}ms]\x1b[0m\r\n`;
    this.appendOutput(session, msg);
    this.outputEmitter.emit(`terminal.output.${sessionId}`, msg);

    try {
      session.pty.kill();
    } catch (err) {
      this.logger.error(`Failed to kill expired terminal session ${sessionId}`, err);
    }

    this.removeSession(sessionId, session);
  }

  private enforceSessionQuota(): void {
    if (this.sessions.size < this.policy.maxSessions) return;
    throw new HttpException(`Terminal session quota exceeded: maximum ${this.policy.maxSessions} active sessions allowed`, HttpStatus.TOO_MANY_REQUESTS);
  }

  private enforceInputLimit(data: string): void {
    const byteLength = Buffer.byteLength(data, 'utf8');
    if (byteLength <= this.policy.maxInputBytes) return;
    throw new PayloadTooLargeException(`Terminal input exceeds maximum ${this.policy.maxInputBytes} bytes`);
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
