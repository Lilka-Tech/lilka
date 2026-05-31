import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { summarizeCommandWithArgs } from '@/server/shared/helpers/log-redaction.helper';
import { SkillExecutionContract } from '../../domain/contracts/skill-execution.contract';

@Injectable()
export class SkillBashAdapter implements SkillExecutionContract {
  constructor(
    @InjectPinoLogger(SkillBashAdapter.name)
    private readonly logger: PinoLogger,
    private readonly bashAdapter: BashAdapter,
  ) {}

  async execAsync(command: string, args: string[], options?: { timeout?: number; cwd?: string }): Promise<{ stdout: string; stderr: string }> {
    this.logger.info({ command: summarizeCommandWithArgs(command, args), timeout: options?.timeout }, 'Executing bash command');
    const timeout = options?.timeout ?? 30000;

    const stdout = await this.bashAdapter.runBashWithArgs(command, args, timeout);
    this.logger.debug({ stdoutLength: stdout.length }, 'Bash command completed');
    return { stdout, stderr: '' };
  }
}
