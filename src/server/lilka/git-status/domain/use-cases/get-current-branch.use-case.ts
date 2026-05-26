import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../../domain/contracts/git-service.contract';

@Injectable()
export class GetCurrentBranchUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { cwd: string }): Promise<{ branch: string; detached: boolean }> {
    this.logger.info(`Getting current branch for ${data.cwd}`);

    const result = await this.gitService.getCurrentBranch(data.cwd);

    this.logger.info(`Current branch: ${result.branch}, detached: ${result.detached}`);

    return result;
  }
}
