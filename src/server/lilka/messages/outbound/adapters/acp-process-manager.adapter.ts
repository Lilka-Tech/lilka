import { type ChildProcess, spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';

export interface AcpProcess {
  child: ChildProcess;
  stdin: NodeJS.WritableStream;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  kill(): void;
}

@Injectable()
export class AcpProcessManager {
  constructor(
    @InjectPinoLogger(AcpProcessManager.name)
    private readonly logger: PinoLogger,
  ) {}

  spawn(agent: AgentEntity, abortSignal?: AbortSignal, overrides?: { command?: string; args?: string; env?: string }): AcpProcess {
    const command = overrides?.command ?? agent.acpCommand;
    if (!command) throw new Error(`Agent ${agent.id} has no ACP command configured`);
    const args = this.parseArgs(overrides?.args !== undefined ? overrides.args : agent.acpArgs);
    const env = { ...process.env, ...this.parseEnv(overrides?.env !== undefined ? overrides.env : agent.acpEnv) };

    this.logger.info(`Spawning ACP process: ${command} ${args.join(' ')}`);

    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
      shell: true,
    });

    const kill = () => {
      if (!child.killed) {
        child.kill('SIGTERM');
        this.logger.info(`Killed ACP process pid=${child.pid}`);
      }
    };

    if (abortSignal) {
      abortSignal.addEventListener('abort', kill, { once: true });
    }

    child.on('error', (err) => {
      this.logger.error(`ACP process error: ${err.message}`);
    });

    if (!child.stdin || !child.stdout || !child.stderr) {
      kill();
      throw new Error(`ACP process stdio was not available for ${command}`);
    }

    return {
      child,
      stdin: child.stdin,
      stdout: child.stdout,
      stderr: child.stderr,
      kill,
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
