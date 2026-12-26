import { type ChildProcess, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { spawnWindowsJob, type WindowsJobLaunch } from '@/server/shared/helpers/windows-job-process';
import { prepareIsolatedAcpLaunch } from './acp-isolated-launch';
import { acpProcessEnvironment } from './acp-process-environment';
import { OwnedAcpProcessTree } from './owned-acp-process-tree';
import { terminateAcpProcess } from './terminate-acp-process';

/**
 * ACP providers are launched from npx/bunx, PATH-resolved CLIs, or absolute
 * binaries under ~/.config/lilkatech/lilka/acp. None of them should inherit the Lilka server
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
  /** Await actual exit when available; optional for existing synchronous transport stubs. */
  terminate?(): Promise<void>;
  /** Transfer cancellation ownership from setup to the active prompt. */
  detachAbortSignal?(): void;
}

@Injectable()
export class AcpProcessManager implements OnApplicationShutdown {
  private static readonly ownedTerminations = new Set<() => Promise<void>>();
  private static activeProcesses = 0;
  static readonly maxProcesses = 8;
  static resourceSnapshot() {
    return { active: AcpProcessManager.activeProcesses, limit: AcpProcessManager.maxProcesses };
  }
  getResourceSnapshot() {
    return AcpProcessManager.resourceSnapshot();
  }
  private readonly shutdownCleanupErrors: Error[] = [];
  recordShutdownCleanupFailure(error: unknown): void {
    if (this.shutdownCleanupErrors.length < 8)
      this.shutdownCleanupErrors.push(new Error(error instanceof Error ? error.message.slice(0, 4096) : String(error).slice(0, 4096)));
  }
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
    if (AcpProcessManager.activeProcesses >= AcpProcessManager.maxProcesses) throw new Error('ACP_PROCESS_CAPACITY');
    const isolated = overrides?.isolatedEvaluation
      ? prepareIsolatedAcpLaunch(command, args, configuredEnv, overrides.isolatedEvaluation.cwd, overrides.isolatedEvaluation.publicationToolName)
      : null;
    const env = isolated?.env ?? acpProcessEnvironment(configuredEnv);

    this.logger.info(isolated ? 'Spawning isolated ACP process' : `Spawning ACP process: ${command} ${args.join(' ')}`);

    // Spawn the ACP binary directly. Using `shell: true` routes the launch
    // through `/bin/sh -c`, which both opens a command-injection surface and,
    // under this runtime's file-descriptor pressure, intermittently fails the
    // piped-stdio launch with `EBADF: bad file descriptor, posix_spawn
    // '/bin/sh'`. ACP commands are always an absolute binary path plus an argv
    // array, so no shell is needed.
    AcpProcessManager.activeProcesses++;
    let counted = true;
    const release = () => {
      if (counted) {
        counted = false;
        AcpProcessManager.activeProcesses--;
      }
    };
    let child: ChildProcess;
    let windowsJob: WindowsJobLaunch | undefined;
    const processOptions = {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
      cwd: isolated?.cwd ?? resolveAcpSpawnCwd(command),
      detached: process.platform !== 'win32' || !!isolated,
      windowsHide: true,
    } as const;
    try {
      if (process.platform === 'win32') {
        windowsJob = spawnWindowsJob(isolated?.command ?? command, isolated?.args ?? args, { ...processOptions, stdio: ['pipe', 'pipe', 'pipe'] });
        child = windowsJob.child;
      } else
        child = spawn(isolated?.command ?? command, isolated?.args ?? args, {
          stdio: ['pipe', 'pipe', 'pipe'],
          env,
          cwd: isolated?.cwd ?? resolveAcpSpawnCwd(command),
          detached: true,
          windowsHide: true,
        });
    } catch (error) {
      release();
      isolated?.cleanup();
      throw error;
    }
    // Capacity belongs to a live process, not to a successful kill promise:
    // release is idempotent, so a failed termination can never leak a slot.
    child.once('exit', release);
    let ownedTree: OwnedAcpProcessTree | undefined;
    try {
      if (child.pid && process.platform !== 'win32') ownedTree = new OwnedAcpProcessTree(child);
    } catch (error) {
      // Ownership inspection failed: never expose this process to callers. Keep its
      // admission lease until direct-child exit is confirmed, including cleanup retries.
      child.on('error', (failure) => this.logger.error(`ACP failed ownership process error: ${failure.message}`));
      let cleanup: Promise<void> | undefined;
      const cleanupUnverified = (): Promise<void> =>
        (cleanup ??= terminateAcpProcess(child)
          .then(() => {
            release();
            isolated?.cleanup();
            AcpProcessManager.ownedTerminations.delete(cleanupUnverified);
          })
          .finally(() => {
            cleanup = undefined;
          }));
      AcpProcessManager.ownedTerminations.add(cleanupUnverified);
      void cleanupUnverified().catch((failure) =>
        this.logger.error(`ACP failed ownership cleanup: ${failure instanceof Error ? failure.message : String(failure)}`),
      );
      throw error;
    }

    let spawnError: Error | null = null;
    // `EBADF` and similar launch failures surface asynchronously via the
    // 'error' event with no pid, rather than throwing from spawn(). Capture the
    // first error so callers can retry on a transient descriptor failure.
    child.once('error', (err) => {
      spawnError = err;
    });

    let termination: Promise<void> | undefined;
    const terminate = (): Promise<void> => {
      if (termination) return termination;
      termination = (windowsJob ? windowsJob.terminate() : terminateAcpProcess(child, { isolatedProcessGroup: Boolean(isolated), ownedTree }))
        .then(() => {
          release();
          AcpProcessManager.ownedTerminations.delete(terminate);
          isolated?.cleanup();
          if (child.pid) this.logger.info(`ACP process exit confirmed pid=${child.pid}`);
        })
        .finally(() => {
          termination = undefined;
        });
      return termination;
    };
    // Synchronous abort callbacks retain their API and handle asynchronous cleanup errors.
    const kill = () => {
      void terminate().catch((error) => {
        this.logger.error(`ACP termination failed pid=${child.pid}: ${error instanceof Error ? error.message : String(error)}`);
        if (child.exitCode === null && child.signalCode === null) {
          const retry = setTimeout(kill, 2_000);
          retry.unref?.();
        }
      });
    };

    if (windowsJob)
      void windowsJob.ready.catch((error) => {
        this.logger.error({ code: 'WINDOWS_JOB_SETUP_FAILED', error: error.message }, 'ACP Windows job setup failed');
        kill();
      });

    child.once('close', () => {
      // Closing inherited stdio does not prove grandchildren have exited.
      kill();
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

    AcpProcessManager.ownedTerminations.add(terminate);
    return {
      child,
      stdin: child.stdin,
      stdout: child.stdout,
      stderr: child.stderr,
      kill,
      terminate,
      detachAbortSignal: () => abortSignal?.removeEventListener('abort', kill),
    };
  }

  async onApplicationShutdown(): Promise<void> {
    const settled = await Promise.allSettled([...AcpProcessManager.ownedTerminations].map((terminate) => terminate()));
    const failures = settled.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    const cleanupErrors = this.shutdownCleanupErrors.splice(0);
    if (failures.length || cleanupErrors.length)
      throw new AggregateError([...failures.map((result) => result.reason), ...cleanupErrors], 'ACP process-tree or resource shutdown incomplete');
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
