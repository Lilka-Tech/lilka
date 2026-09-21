import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { Socket } from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Inject, Injectable, OnApplicationShutdown, Optional } from '@nestjs/common';

export const LAYA_RUNTIME_OPTIONS = Symbol('LAYA_RUNTIME_OPTIONS');

export interface LayaRuntimeStatus {
  state: 'healthy' | 'unhealthy' | 'stopped';
  ownership: 'lilka' | 'external' | 'stopped';
  endpoint: string;
  checkpointPath: string;
  checkpoint?: string;
  pid?: number;
  error?: string;
  canStart: boolean;
  canStop: boolean;
}

interface LayaRuntimeOptions {
  endpoint: string;
  host: string;
  port: number;
  checkpointPath: string;
  pythonPath: string;
  serverPath: string;
  spawnProcess: typeof spawn;
  fetch: typeof fetch;
  portOpen: (host: string, port: number) => Promise<boolean>;
}

const wait = (milliseconds: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

@Injectable()
export class LayaRuntimeService implements OnApplicationShutdown {
  private child?: ChildProcessWithoutNullStreams;
  private startPromise?: Promise<LayaRuntimeStatus>;
  private lastError?: string;
  private readonly options: LayaRuntimeOptions;

  constructor(@Optional() @Inject(LAYA_RUNTIME_OPTIONS) overrides?: Partial<LayaRuntimeOptions>) {
    const port = overrides?.port ?? 1235;
    const host = overrides?.host ?? '127.0.0.1';
    this.options = {
      endpoint: overrides?.endpoint ?? `http://${host}:${port}/v1/systemone`,
      host,
      port,
      checkpointPath: overrides?.checkpointPath ?? join(homedir(), '.lmstudio/models/aac6fef/laya-typed-decisions-mlx'),
      pythonPath: overrides?.pythonPath ?? join(homedir(), '.lilka/runtimes/laya-mlx/bin/python'),
      serverPath: overrides?.serverPath ?? resolve(process.cwd(), 'scripts/laya-system-one/server.py'),
      spawnProcess: overrides?.spawnProcess ?? spawn,
      fetch: overrides?.fetch ?? fetch,
      portOpen: overrides?.portOpen ?? this.isPortOpen,
    };
  }

  async status(): Promise<LayaRuntimeStatus> {
    try {
      const response = await this.options.fetch(this.healthEndpoint(), { signal: AbortSignal.timeout(1_500) });
      if (response.ok) {
        const body = (await response.json()) as { engine?: unknown; checkpoint?: unknown };
        if (body.engine === 'laya') {
          const owned = Boolean(this.child && this.child.exitCode === null);
          return {
            state: 'healthy',
            ownership: owned ? 'lilka' : 'external',
            endpoint: this.options.endpoint,
            checkpointPath: this.options.checkpointPath,
            checkpoint: typeof body.checkpoint === 'string' ? body.checkpoint : undefined,
            pid: owned ? this.child?.pid : undefined,
            canStart: false,
            canStop: owned,
          };
        }
      }
    } catch {
      // A TCP probe below distinguishes stopped from an occupied unhealthy port.
    }
    const occupied = await this.options.portOpen(this.options.host, this.options.port);
    return {
      state: occupied ? 'unhealthy' : 'stopped',
      ownership: occupied ? 'external' : 'stopped',
      endpoint: this.options.endpoint,
      checkpointPath: this.options.checkpointPath,
      error: occupied ? 'Port is occupied by a service that is not a healthy Laya runtime.' : this.lastError,
      canStart: !occupied,
      canStop: false,
    };
  }

  async start(): Promise<LayaRuntimeStatus> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startOnce().finally(() => {
      this.startPromise = undefined;
    });
    return this.startPromise;
  }

  async stop(): Promise<LayaRuntimeStatus> {
    const child = this.child;
    if (!child || child.exitCode !== null) return this.status();
    child.kill('SIGTERM');
    await Promise.race([new Promise<void>((resolvePromise) => child.once('exit', () => resolvePromise())), wait(3_000)]);
    if (child.exitCode === null) child.kill('SIGKILL');
    this.child = undefined;
    return this.status();
  }

  async decide(input: { state: string; questionId: string; instructions: string; candidates: Array<{ id: string; description: string }> }) {
    const status = await this.status();
    if (status.state !== 'healthy') throw new Error(status.error ?? 'Laya runtime is not running.');
    const criteria = Object.fromEntries(input.candidates.map((candidate) => [candidate.id, candidate.description]));
    const response = await this.options.fetch(this.options.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'laya-typed-decisions',
        state: input.state,
        questions: { [input.questionId]: { type: 'choice', instructions: input.instructions, criteria } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await response.json()) as unknown;
    if (!response.ok) throw new Error(`Laya returned HTTP ${response.status}: ${JSON.stringify(body)}`);
    return body;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async startOnce(): Promise<LayaRuntimeStatus> {
    const current = await this.status();
    if (current.state === 'healthy') return current;
    if (current.state === 'unhealthy') throw new Error(current.error);
    await Promise.all([
      access(this.options.checkpointPath).catch(() => {
        throw new Error(`Laya checkpoint not found at ${this.options.checkpointPath}`);
      }),
      access(this.options.pythonPath).catch(() => {
        throw new Error(`Laya Python runtime not found at ${this.options.pythonPath}`);
      }),
      access(this.options.serverPath).catch(() => {
        throw new Error(`Laya server script not found at ${this.options.serverPath}`);
      }),
    ]);
    this.lastError = undefined;
    const child = this.options.spawnProcess(
      this.options.pythonPath,
      [this.options.serverPath, '--model', this.options.checkpointPath, '--host', this.options.host, '--port', String(this.options.port)],
      { stdio: 'pipe' },
    );
    this.child = child;
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk)}`.slice(-4_000);
    });
    child.once('exit', (code) => {
      if (this.child === child) this.child = undefined;
      if (code && code !== 0) this.lastError = stderr.trim() || `Laya exited with code ${code}`;
    });
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const next = await this.status();
      if (next.state === 'healthy') return next;
      if (child.exitCode !== null) break;
      await wait(250);
    }
    if (child.exitCode === null) child.kill('SIGTERM');
    this.child = undefined;
    throw new Error(stderr.trim() || 'Laya did not become healthy within 10 seconds.');
  }

  private healthEndpoint(): string {
    return new URL('/health', this.options.endpoint).toString();
  }

  private readonly isPortOpen = (host: string, port: number): Promise<boolean> =>
    new Promise((resolvePromise) => {
      const socket = new Socket();
      const finish = (open: boolean) => {
        socket.destroy();
        resolvePromise(open);
      };
      socket.setTimeout(500);
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));
      socket.connect(port, host);
    });
}
