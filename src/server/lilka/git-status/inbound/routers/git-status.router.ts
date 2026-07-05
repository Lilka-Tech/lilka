import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { GetCurrentBranchUseCase } from '../../domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from '../../domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from '../../domain/use-cases/get-workspace-git-status.use-case';
import { StageFileUseCase } from '../../domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from '../../domain/use-cases/unstage-file.use-case';
import {
  type CurrentBranchInput,
  CurrentBranchInputSchema,
  CurrentBranchResponseSchema,
  type StageFileInput,
  StageFileInputSchema,
  StageResponseSchema,
  type StatusInput,
  StatusInputSchema,
  StatusResponseSchema,
  type UnstageFileInput,
  UnstageFileInputSchema,
  UnstageResponseSchema,
} from '../dtos/git-status.dto';

@Router()
export class GitStatusRouter {
  constructor(
    @InjectPinoLogger(GitStatusRouter.name)
    private readonly logger: PinoLogger,
    private readonly getCurrentBranchUseCase: GetCurrentBranchUseCase,
    private readonly getGitStatusUseCase: GetGitStatusUseCase,
    private readonly getWorkspaceGitStatusUseCase: GetWorkspaceGitStatusUseCase,
    private readonly stageFileUseCase: StageFileUseCase,
    private readonly unstageFileUseCase: UnstageFileUseCase,
  ) {}

  @Query({
    input: CurrentBranchInputSchema,
    output: CurrentBranchResponseSchema,
  })
  async queryCurrentBranch(@Input() data: CurrentBranchInput) {
    this.logger.info('Querying current branch');

    return await this.getCurrentBranchUseCase.execute(data);
  }

  @Query({
    input: StatusInputSchema,
    output: StatusResponseSchema,
  })
  async queryGitStatus(@Input() data: StatusInput) {
    this.logger.info('Querying git status');

    return await this.getGitStatusUseCase.execute(data);
  }

  @Query({
    input: StatusInputSchema,
    output: StatusResponseSchema,
  })
  async queryWorkspaceGitStatus(@Input() data: StatusInput) {
    this.logger.info('Querying workspace git status');

    return await this.getWorkspaceGitStatusUseCase.execute(data);
  }

  @Mutation({
    input: StageFileInputSchema,
    output: StageResponseSchema,
  })
  async stageFile(@Input() data: StageFileInput) {
    this.logger.info('Staging file %s', data.path);

    return await this.stageFileUseCase.execute(data);
  }

  @Mutation({
    input: UnstageFileInputSchema,
    output: UnstageResponseSchema,
  })
  async unstageFile(@Input() data: UnstageFileInput) {
    this.logger.info('Unstaging file %s', data.path);

    return await this.unstageFileUseCase.execute(data);
  }
}
