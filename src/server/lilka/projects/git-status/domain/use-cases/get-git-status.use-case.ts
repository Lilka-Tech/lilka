import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../../domain/contracts/git-service.contract';
import type { GitStatusEntity } from '../../domain/entities/git-status.entity';

@Injectable()
export class GetGitStatusUseCase {
  constructor(
    @InjectPinoLogger(GetGitStatusUseCase.name)
    private readonly logger: PinoLogger,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { cwd: string }): Promise<GitStatusEntity> {
    this.logger.info(`Getting git status for ${data.cwd}`);

    const result = await this.gitService.getGitStatus(data.cwd);

    this.logger.info(`Git status: ${JSON.stringify(result)}`);

    return result;
  }
}
