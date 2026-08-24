import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { GetCurrentBranchUseCase } from '../../domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from '../../domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from '../../domain/use-cases/get-workspace-git-status.use-case';
import {
  CheckoutRepositoryBranchUseCase,
  CommitRepositoryUseCase,
  CreateRepositoryBranchUseCase,
  PullRepositoryUseCase,
  PushRepositoryUseCase,
} from '../../domain/use-cases/project-git-operations.use-case';
import { QueryProjectGitOverviewUseCase } from '../../domain/use-cases/query-project-git-overview.use-case';
import { QueryRepositoryBranchesUseCase } from '../../domain/use-cases/query-repository-branches.use-case';
import { StageFileUseCase } from '../../domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from '../../domain/use-cases/unstage-file.use-case';
import {
  CheckoutRepositoryBranchInputSchema,
  CommitRepositoryInputSchema,
  CreateRepositoryBranchInputSchema,
  type CurrentBranchInput,
  CurrentBranchInputSchema,
  CurrentBranchResponseSchema,
  GitCommandResponseSchema,
  ProjectGitOverviewInputSchema,
  ProjectGitOverviewResponseSchema,
  ProjectGitScopedInputSchema,
  PullRepositoryInputSchema,
  PushRepositoryInputSchema,
  RepositoryBranchesResponseSchema,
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
    private readonly queryProjectGitOverviewUseCase: QueryProjectGitOverviewUseCase,
    private readonly queryRepositoryBranchesUseCase: QueryRepositoryBranchesUseCase,
    private readonly checkoutRepositoryBranchUseCase: CheckoutRepositoryBranchUseCase,
    private readonly createRepositoryBranchUseCase: CreateRepositoryBranchUseCase,
    private readonly pullRepositoryUseCase: PullRepositoryUseCase,
    private readonly pushRepositoryUseCase: PushRepositoryUseCase,
    private readonly commitRepositoryUseCase: CommitRepositoryUseCase,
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

  @Query({
    input: ProjectGitOverviewInputSchema,
    output: ProjectGitOverviewResponseSchema,
  })
  async queryProjectGitOverview(@Input() data: { projectId: string }) {
    this.logger.info('Querying project git overview');

    return await this.queryProjectGitOverviewUseCase.execute(data);
  }

  @Query({
    input: ProjectGitScopedInputSchema,
    output: RepositoryBranchesResponseSchema,
  })
  async queryRepositoryBranches(@Input() data: { projectId: string; repositoryPath: string }) {
    this.logger.info('Querying repository branches');

    return await this.queryRepositoryBranchesUseCase.execute(data);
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

  @Mutation({
    input: CheckoutRepositoryBranchInputSchema,
    output: GitCommandResponseSchema,
  })
  async checkoutRepositoryBranch(@Input() data: { projectId: string; repositoryPath: string; branch: string }) {
    this.logger.info('Checking out branch %s', data.branch);

    return await this.checkoutRepositoryBranchUseCase.execute(data);
  }

  @Mutation({
    input: CreateRepositoryBranchInputSchema,
    output: GitCommandResponseSchema,
  })
  async createRepositoryBranch(@Input() data: { projectId: string; repositoryPath: string; name: string; startPoint?: string }) {
    this.logger.info('Creating branch %s', data.name);

    return await this.createRepositoryBranchUseCase.execute(data);
  }

  @Mutation({
    input: PullRepositoryInputSchema,
    output: GitCommandResponseSchema,
  })
  async pullRepository(@Input() data: { projectId: string; repositoryPath: string; remote?: string; branch?: string }) {
    this.logger.info('Pulling repository');

    return await this.pullRepositoryUseCase.execute(data);
  }

  @Mutation({
    input: PushRepositoryInputSchema,
    output: GitCommandResponseSchema,
  })
  async pushRepository(
    @Input() data: { projectId: string; repositoryPath: string; remote?: string; branch?: string; setUpstream?: boolean },
  ) {
    this.logger.info('Pushing repository');

    return await this.pushRepositoryUseCase.execute(data);
  }

  @Mutation({
    input: CommitRepositoryInputSchema,
    output: GitCommandResponseSchema,
  })
  async commitRepository(@Input() data: { projectId: string; repositoryPath: string; message: string }) {
    this.logger.info('Committing repository');

    return await this.commitRepositoryUseCase.execute(data);
  }
}
