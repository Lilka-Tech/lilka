import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../../domain/contracts/git-service.contract';

@Injectable()
export class StageFileUseCase {
  constructor(
    @InjectPinoLogger(StageFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { cwd: string; path: string }): Promise<{ success: boolean }> {
    this.logger.info(`Staging file ${data.path}`);

    const result = await this.gitService.stageFile(data.cwd, data.path);

    this.logger.info(`Staged file ${data.path}: ${result.success}`);

    return result;
  }
}
