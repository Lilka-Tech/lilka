import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GitServiceContract } from './domain/contracts/git-service.contract';
import { GitStatusEntity } from './domain/entities/git-status.entity';
import { GetCurrentBranchUseCase } from './domain/use-cases/get-current-branch.use-case';
import { GetGitStatusUseCase } from './domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from './domain/use-cases/get-workspace-git-status.use-case';
import { StageFileUseCase } from './domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from './domain/use-cases/unstage-file.use-case';
import { GitStatusRouter } from './inbound/routers/git-status.router';
import { GitServiceAdapter } from './outbound/adapters/git-service.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([GitStatusEntity])],
  providers: [
    GitStatusRouter,
    GetCurrentBranchUseCase,
    GetGitStatusUseCase,
    GetWorkspaceGitStatusUseCase,
    StageFileUseCase,
    UnstageFileUseCase,
    {
      provide: GitServiceContract,
      useClass: GitServiceAdapter,
    },
  ],
})
export class GitStatusModule {}
