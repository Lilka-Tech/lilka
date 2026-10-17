import { type ChildProcess, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { prepareIsolatedAcpLaunch } from './acp-isolated-launch';

/**
 * ACP providers are launched from npx/bunx, PATH-resolved CLIs, or absolute
 * binaries under ~/.lilka/acp. None of them should inherit the Lilka server
 * checkout as cwd: npm walks upward from cwd and can apply incompatible
 * package.json overrides before npx-based providers (Kilo, Claude ACP, etc.)
 * start.
 */
export function resolveAcpSpawnCwd(_command: string): string {
  return homedir();
}

export interface AcpProcess {
  child: ChildProcess;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  kill(): void;
  /** Transfer cancellation ownership from setup to the active prompt. */
  detachAbortSignal?(): void;
}

@Injectable()
export class AcpProcessManager {
  constructor(
    @InjectPinoLogger(AcpProcessManager.name)
    private readonly logger: PinoLogger,
  ) {}

  spawn(
    agent: AgentEntity,
    abortSignal?: AbortSignal,
    overrides?: { command?: string; args?: string; env?: string; isolatedEvaluation?: { cwd: string; publicationToolName?: string } },
  ): AcpProcess {
    abortSignal?.throwIfAborted();
    const command = overrides?.command ?? agent.acpCommand;
    if (!command) throw new Error(`Agent ${agent.id} has no ACP command configured`);
    const args = this.parseArgs(overrides?.args !== undefined ? overrides.args : agent.acpArgs);
    const configuredEnv = this.parseEnv(overrides?.env !== undefined ? overrides.env : agent.acpEnv);
    const isolated = overrides?.isolatedEvaluation
      ? prepareIsolatedAcpLaunch(command, args, configuredEnv, overrides.isolatedEvaluation.cwd, overrides.isolatedEvaluation.publicationToolName)
      : null;
    const env = isolated?.env ?? { ...process.env, ...configuredEnv };

    this.logger.info(isolated ? 'Spawning isolated ACP process' : `Spawning ACP process: ${command} ${args.join(' ')}`);

    // Spawn the ACP binary directly. Using `shell: true` routes the launch
    // through `/bin/sh -c`, which both opens a command-injection surface and,
    // under this runtime's file-descriptor pressure, intermittently fails the
    // piped-stdio launch with `EBADF: bad file descriptor, posix_spawn
    // '/bin/sh'`. ACP commands are always an absolute binary path plus an argv
    // array, so no shell is needed.
    const child = spawn(isolated?.command ?? command, isolated?.args ?? args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
      cwd: isolated?.cwd ?? resolveAcpSpawnCwd(command),
      detached: !!isolated,
      windowsHide: true,
    });

    let spawnError: Error | null = null;
    // `EBADF` and similar launch failures surface asynchronously via the
    // 'error' event with no pid, rather than throwing from spawn(). Capture the
    // first error so callers can retry on a transient descriptor failure.
    child.once('error', (err) => {
      spawnError = err;
    });

    let terminating = false;
    const kill = () => {
      if (!terminating && !child.killed) {
        terminating = true;
        if (isolated && child.pid) {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {}
        } else child.kill('SIGTERM');
        this.logger.info(`Killed ACP process pid=${child.pid}`);
      }
    };

    child.once('close', () => {
      terminating = true;
      isolated?.cleanup();
      abortSignal?.removeEventListener('abort', kill);
    });

    if (abortSignal) {
      abortSignal.addEventListener('abort', kill, { once: true });
    }

    child.on('error', (err) => {
      this.logger.error(`ACP process error: ${err.message}`);
    });

    // A failed launch (e.g. transient `EBADF` from posix_spawn under fd
    // pressure) leaves the child without a pid and without usable stdio.
    // Surface it synchronously so the connection layer can retry the spawn.
    if (spawnError || child.pid === undefined || !child.stdin || !child.stdout || !child.stderr) {
      kill();
      isolated?.cleanup();
      const detail = spawnError ? `: ${(spawnError as Error).message}` : '';
      throw new Error(`ACP process failed to spawn for ${command}${detail}`);
    }

    return {
      child,
      stdin: child.stdin,
      stdout: child.stdout,
      stderr: child.stderr,
      kill,
      detachAbortSignal: () => abortSignal?.removeEventListener('abort', kill),
    };
  }

  private parseArgs(rawArgs?: string | null): string[] {
    if (!rawArgs?.trim()) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawArgs);
    } catch (error) {
      throw new Error(`Invalid ACP args JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
      throw new Error('Invalid ACP args: expected a JSON array of strings');
    }
    return parsed;
  }

  private parseEnv(rawEnv?: string | null): NodeJS.ProcessEnv {
    if (!rawEnv?.trim()) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawEnv);
    } catch (error) {
      throw new Error(`Invalid ACP env JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid ACP env: expected a JSON object');
    }
    return Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => {
        if (value == null) return [key, undefined];
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [key, String(value)];
        throw new Error(`Invalid ACP env value for ${key}: expected string, number, boolean or null`);
      }),
    );
  }
}
