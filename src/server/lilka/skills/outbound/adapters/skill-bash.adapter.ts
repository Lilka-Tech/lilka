import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { SkillExecutionContract } from '../../domain/contracts/skill-execution.contract';

@Injectable()
export class SkillBashAdapter extends SkillExecutionContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly bashAdapter: BashAdapter,
  ) {
    super();
  }

  async execAsync(command: string, args: string[], options?: { timeout?: number; cwd?: string }): Promise<{ stdout: string; stderr: string }> {
    this.logger.info({ command, args: args.length, timeout: options?.timeout }, 'Executing bash command');
    const timeout = options?.timeout ?? 30000;

    const stdout = await this.bashAdapter.runBashWithArgs(command, args, timeout);
    this.logger.debug({ stdoutLength: stdout.length }, 'Bash command completed');
    return { stdout, stderr: '' };
  }
}
