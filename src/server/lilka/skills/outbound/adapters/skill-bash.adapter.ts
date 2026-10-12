import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { summarizeCommandWithArgs } from '@/server/shared/helpers/log-redaction.helper';
import { SkillExecutionContract } from '../../domain/contracts/skill-execution.contract';

@Injectable()
export class SkillBashAdapter implements SkillExecutionContract {
  constructor(
    @InjectPinoLogger(SkillBashAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async execAsync(
    command: string,
    args: string[],
    options?: { timeout?: number; cwd?: string; env?: Record<string, string> },
  ): Promise<{ stdout: string; stderr: string }> {
    this.logger.info({ command: summarizeCommandWithArgs(command, args), timeout: options?.timeout }, 'Executing skill script');
    const timeout = options?.timeout ?? 30000;

    const result = await ExecHelper.execFile(command, args, {
      timeout,
      shell: false,
      cwd: options?.cwd,
      env: options?.env ? { ...process.env, ...options.env } : undefined,
    });

    if (result.exitCode !== null && result.exitCode !== 0) {
      throw new Error(result.stderr || result.stdout || `Script exited with code ${result.exitCode}`);
    }

    this.logger.debug({ stdoutLength: result.stdout.length }, 'Skill script completed');
    return { stdout: result.stdout, stderr: result.stderr };
  }
}
