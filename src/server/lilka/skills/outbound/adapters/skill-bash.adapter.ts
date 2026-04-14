import { Injectable } from '@nestjs/common';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { SkillExecutionContract } from '../../domain/contracts/skill-execution.contract';

@Injectable()
export class SkillBashAdapter extends SkillExecutionContract {
  private readonly bashAdapter = new BashAdapter();

  async execAsync(
    command: string,
    args: string[],
    options?: { timeout?: number; cwd?: string },
  ): Promise<{ stdout: string; stderr: string }> {
    const timeout = options?.timeout ?? 30000;

    const stdout = await this.bashAdapter.runBashWithArgs(command, args, timeout);
    return { stdout, stderr: '' };
  }
}
