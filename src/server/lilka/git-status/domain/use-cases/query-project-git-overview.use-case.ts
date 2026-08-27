import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectGitBoundaryService } from '../../services/project-git-boundary.service';
import { GitServiceContract } from '../contracts/git-service.contract';

export interface ProjectGitRepositoryOverviewItem {
  path: string;
  name: string;
  branch: string;
  detached: boolean;
  dirtyCount: number;
  stagedCount: number;
  ahead: number | null;
  behind: number | null;
  hasUpstream: boolean;
  hasOrigin: boolean;
}

@Injectable()
export class QueryProjectGitOverviewUseCase {
  constructor(
    @InjectPinoLogger(QueryProjectGitOverviewUseCase.name)
    private readonly logger: PinoLogger,
    private readonly boundary: ProjectGitBoundaryService,
    private readonly gitService: GitServiceContract,
  ) {}

  async execute(data: { projectId: string }): Promise<{ repositories: ProjectGitRepositoryOverviewItem[] }> {
    this.logger.info('Querying project git overview for %s', data.projectId);
    const { repositories } = await this.boundary.resolveRepository(data.projectId);

    const items = await Promise.all(
      repositories.map(async (repositoryPath) => {
        const overview = await this.gitService.getRepositoryOverview(repositoryPath);
        return {
          path: repositoryPath,
          name: path.basename(repositoryPath),
          ...overview,
        };
      }),
    );

    return { repositories: items };
  }
}
