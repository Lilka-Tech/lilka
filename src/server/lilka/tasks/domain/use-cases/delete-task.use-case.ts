import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { CancelTaskUseCase } from './cancel-task.use-case';

@Injectable()
export class DeleteTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly cancelTaskUseCase: CancelTaskUseCase,
    private readonly worktrees: WorktreeService,
    @InjectPinoLogger(DeleteTaskUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
  ) {}

  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      // Deleting a live task must first abort its in-process execution. Without
      // this, a still-running model stream can continue after the card leaves
      // the UI and later write stale execution state back to the database.
      await this.cancelTaskUseCase.execute(id);
      const task = await this.taskRepository.delete(id);
      if (!task) {
        this.logger.warn(`error=Task ${id} not found for deletion`);
      }
      if (task) {
        const cleanup = await this.worktrees.cleanupOwnedSelection('task', id, task.workspaceSelection);
        for (const preserved of cleanup.filter((entry) => entry.outcome === 'preserved')) {
          this.logger.warn(`Preserved orphan worktree ${preserved.worktreePath}: ${preserved.reason}`);
        }
        await this.remoteGitBranches?.cleanupOwner('task', id);
      }
      this.logger.debug(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
