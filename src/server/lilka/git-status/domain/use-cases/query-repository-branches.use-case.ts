import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../contracts/git-service.contract';
import { ProjectGitBoundaryService } from '../services/project-git-boundary.service';

@Injectable()
export class QueryRepositoryBranchesUseCase {
  constructor(
    @InjectPinoLogger(QueryRepositoryBranchesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { projectId: string; repositoryPath: string }): Promise<{ branches: string[]; currentBranch: string }> {
    this.logger.info('Querying repository branches for project %s', data.projectId);
    const { repositoryPath } = await this.boundary.resolveRepository(data.projectId, data.repositoryPath);
    const [branches, current] = await Promise.all([
      this.gitService.listLocalBranches(repositoryPath),
      this.gitService.getCurrentBranch(repositoryPath),
    ]);
    return { branches, currentBranch: current.branch };
  }
}
