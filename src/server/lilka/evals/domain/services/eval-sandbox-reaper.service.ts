import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { EvalRunRepository } from '../repositories/eval-run.repository';

@Injectable()
export class EvalSandboxReaperService {
  private readonly logger = new Logger(EvalSandboxReaperService.name);

  constructor(
    private readonly runRepo: EvalRunRepository,
    @Optional() private readonly worktrees?: WorktreeService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    const abortedCount = await this.runRepo.markStaleRunningAborted().catch(() => 0);
    const repoPaths: string[] = [];
    if (this.dataSource?.hasMetadata(ProjectEntity)) {
      const projects = await this.dataSource
        .getRepository(ProjectEntity)
        .find()
        .catch(() => []);
      for (const project of projects) {
        if (project.localFolderPath) repoPaths.push(project.localFolderPath);
      }
    }
    const removedSandboxes = this.worktrees ? await this.worktrees.reapOrphanEvalWorktrees(repoPaths).catch(() => 0) : 0;
    if (abortedCount > 0 || removedSandboxes > 0) {
      this.logger.log(`Eval sandbox reaper: abortedRuns=${abortedCount} removedSandboxes=${removedSandboxes}`);
    }
  }
}
