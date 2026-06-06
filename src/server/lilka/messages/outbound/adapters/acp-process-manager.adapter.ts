import { spawn, type ChildProcess } from 'node:child_process';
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

  spawn(agent: AgentEntity, abortSignal?: AbortSignal): AcpProcess {
    const command = agent.acpCommand!;
    const args = agent.acpArgs ? JSON.parse(agent.acpArgs) : [];
    const env = agent.acpEnv ? { ...process.env, ...JSON.parse(agent.acpEnv) } : process.env;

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

    return {
      child,
      stdin: child.stdin!,
      stdout: child.stdout!,
      stderr: child.stderr!,
      kill,
    };
  }
}
