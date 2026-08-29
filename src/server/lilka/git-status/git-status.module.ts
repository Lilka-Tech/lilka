import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { GitServiceContract } from './domain/contracts/git-service.contract';
import { GitStatusEntity } from './domain/entities/git-status.entity';
import { GetCurrentBranchUseCase } from './domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from './domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from './domain/use-cases/get-workspace-git-status.use-case';
import { QueryProjectGitOverviewUseCase } from './domain/use-cases/query-project-git-overview.use-case';
import { QueryRepositoryBranchesUseCase } from './domain/use-cases/query-repository-branches.use-case';
import { GitStatusRouter } from './inbound/routers/git-status.router';
import { GitServiceAdapter } from './outbound/adapters/git-service.adapter';
import { ProjectGitBoundaryService } from './services/project-git-boundary.service';

@Module({
  imports: [TypeOrmModule.forFeature([GitStatusEntity]), ProjectsModule],
  providers: [
    GitStatusRouter,
    GetCurrentBranchUseCase,
    GetGitStatusUseCase,
    GetWorkspaceGitStatusUseCase,
    ProjectGitBoundaryService,
    QueryProjectGitOverviewUseCase,
    QueryRepositoryBranchesUseCase,
    {
      provide: GitServiceContract,
      useClass: GitServiceAdapter,
    },
  ],
})
export class GitStatusModule {}
