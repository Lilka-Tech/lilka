import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../../domain/contracts/git-service.contract';

@Injectable()
export class UnstageFileUseCase {
  constructor(
    @InjectPinoLogger(UnstageFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { cwd: string; path: string }): Promise<{ success: boolean }> {
    this.logger.info(`Unstaging file ${data.path}`);

    const result = await this.gitService.unstageFile(data.cwd, data.path);

    this.logger.info(`Unstaged file ${data.path}: ${result.success}`);

    return result;
  }
}
