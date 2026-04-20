import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentBranchInput, StageFileInput, StatusInput, UnstageFileInput } from '../../domain/dtos/git-status.dto';
import { GetCurrentBranchUseCase } from '../../domain/use-cases/get-current-branch.use-case';
import { GetStatusUseCase } from '../../domain/use-cases/get-status.use-case';
import { StageFileUseCase } from '../../domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from '../../domain/use-cases/unstage-file.use-case';
import { GitStatusResponseDto } from '../response-dtos/git-status.response-dto';

@Router({ alias: 'gitRouter' })
export class GitStatusRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getCurrentBranchUseCase: GetCurrentBranchUseCase,
    private readonly getStatusUseCase: GetStatusUseCase,
    private readonly stageFileUseCase: StageFileUseCase,
    private readonly unstageFileUseCase: UnstageFileUseCase,
  ) {}

  @Query({ input: CurrentBranchInput, output: GitStatusResponseDto.CurrentBranchResponse })
  async currentBranch(@Input() data: { cwd: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.getCurrentBranchUseCase.execute(data.cwd);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ input: StatusInput, output: GitStatusResponseDto.StatusResponse })
  async status(@Input() data: { cwd: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.getStatusUseCase.execute(data.cwd);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: StageFileInput, output: GitStatusResponseDto.StageResponse })
  async stageFile(@Input() data: { cwd: string; path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.stageFileUseCase.execute(data.cwd, data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: UnstageFileInput, output: GitStatusResponseDto.UnstageResponse })
  async unstageFile(@Input() data: { cwd: string; path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.unstageFileUseCase.execute(data.cwd, data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
