import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { GitServiceContract } from './domain/contracts/git-service.contract';
import { GitStatusEntity } from './domain/entities/git-status.entity';
import { GitBranchValidationService } from './domain/services/git-branch-validation.service';
import { ProjectGitBoundaryService } from './domain/services/project-git-boundary.service';
import { GetCurrentBranchUseCase } from './domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from './domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from './domain/use-cases/get-workspace-git-status.use-case';
import {
  CheckoutRepositoryBranchUseCase,
  CommitRepositoryUseCase,
  CreateRepositoryBranchUseCase,
  PullRepositoryUseCase,
  PushRepositoryUseCase,
} from './domain/use-cases/project-git-operations.use-case';
import { QueryProjectGitOverviewUseCase } from './domain/use-cases/query-project-git-overview.use-case';
import { QueryRepositoryBranchesUseCase } from './domain/use-cases/query-repository-branches.use-case';
import { StageFileUseCase } from './domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from './domain/use-cases/unstage-file.use-case';
import { GitStatusRouter } from './inbound/routers/git-status.router';
import { GitServiceAdapter } from './outbound/adapters/git-service.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([GitStatusEntity]), ProjectsModule],
  providers: [
    GitStatusRouter,
    GetCurrentBranchUseCase,
    GetGitStatusUseCase,
    GetWorkspaceGitStatusUseCase,
    StageFileUseCase,
    UnstageFileUseCase,
    ProjectGitBoundaryService,
    GitBranchValidationService,
    QueryProjectGitOverviewUseCase,
    QueryRepositoryBranchesUseCase,
    CheckoutRepositoryBranchUseCase,
    CreateRepositoryBranchUseCase,
    PullRepositoryUseCase,
    PushRepositoryUseCase,
    CommitRepositoryUseCase,
    {
      provide: GitServiceContract,
      useClass: GitServiceAdapter,
    },
  ],
})
export class GitStatusModule {}
