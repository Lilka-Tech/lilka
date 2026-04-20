import { Module } from '@nestjs/common';
import { GetCurrentBranchUseCase } from './domain/use-cases/get-current-branch.use-case';
import { GetStatusUseCase } from './domain/use-cases/get-status.use-case';
import { StageFileUseCase } from './domain/use-cases/stage-file.use-case';
import { UnstageFileUseCase } from './domain/use-cases/unstage-file.use-case';
import { GitStatusRouter } from './inbound/routers/git-status.router';

@Module({
  providers: [GitStatusRouter, GetCurrentBranchUseCase, GetStatusUseCase, StageFileUseCase, UnstageFileUseCase],
  exports: [GetCurrentBranchUseCase, GetStatusUseCase, StageFileUseCase, UnstageFileUseCase],
})
export class GitStatusModule {}
