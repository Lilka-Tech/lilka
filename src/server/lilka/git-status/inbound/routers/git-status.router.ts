import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { GetCurrentBranchUseCase } from '../../domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from '../../domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from '../../domain/use-cases/get-workspace-git-status.use-case';
import { QueryProjectGitOverviewUseCase } from '../../domain/use-cases/query-project-git-overview.use-case';
import { QueryRepositoryBranchesUseCase } from '../../domain/use-cases/query-repository-branches.use-case';
import {
  type CurrentBranchInput,
  CurrentBranchInputSchema,
  CurrentBranchResponseSchema,
  ProjectGitOverviewInputSchema,
  ProjectGitOverviewResponseSchema,
  ProjectGitScopedInputSchema,
  RepositoryBranchesResponseSchema,
  type StatusInput,
  StatusInputSchema,
  StatusResponseSchema,
} from '../dtos/git-status.dto';

@Router()
export class GitStatusRouter {
  constructor(
    @InjectPinoLogger(GitStatusRouter.name)
    private readonly logger: PinoLogger,
    private readonly getCurrentBranchUseCase: GetCurrentBranchUseCase,
    private readonly getGitStatusUseCase: GetGitStatusUseCase,
    private readonly getWorkspaceGitStatusUseCase: GetWorkspaceGitStatusUseCase,
    private readonly queryProjectGitOverviewUseCase: QueryProjectGitOverviewUseCase,
    private readonly queryRepositoryBranchesUseCase: QueryRepositoryBranchesUseCase,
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
}
