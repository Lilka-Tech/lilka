import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceRootStatus, WorkspaceSyncStatus } from '../../domain/enums/workspace-lineage.enum';
import { WorkspaceLineageRepository } from '../../domain/repositories/workspace-lineage.repository';
import { WorkspaceRootRepository } from '../../domain/repositories/workspace-root.repository';
import { WorkspaceSessionRepository } from '../../domain/repositories/workspace-session.repository';
import { WorkspaceGitService } from '../../domain/services/workspace-git.service';
import { WorkspaceRootIntegrationCoordinatorService } from '../../domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceRootMigrationSeed } from './workspace-root-migration.seed';

/** Reconciles persisted roots/worktrees after crashes or external Git changes. */
@Injectable()
export class WorkspaceRootReconciliationSeed implements OnApplicationBootstrap {
  constructor(
    private readonly roots: WorkspaceRootRepository,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly sessions: WorkspaceSessionRepository,
    private readonly git: WorkspaceGitService,
    private readonly coordinator: WorkspaceRootIntegrationCoordinatorService,
    private readonly migration: WorkspaceRootMigrationSeed,
    @InjectPinoLogger(WorkspaceRootReconciliationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migration.ensureMigrated();
    for (const root of await this.roots.findAll()) {
      try {
        const commonDir = await this.git.gitCommonDir(root.repositoryPath);
        const registered = await this.git.isRegisteredWorktree(root.repositoryPath, root.worktreePath, root.branch);
        const actualHead = await this.git.resolveCommit(root.repositoryPath, root.branch);
        if (commonDir !== root.gitCommonDir || !registered) {
          await this.pause(root.id, 'The root worktree or Git common directory changed outside Lilka.');
          continue;
        }
        if (actualHead !== root.headSha) {
          await this.pause(root.id, `Branch ${root.branch} moved externally from ${root.headSha} to ${actualHead}.`);
          continue;
        }
        for (const lineage of await this.lineages.findByRootId(root.id)) {
          if (!lineage.activeSessionId || lineage.activeTaskId) continue;
          const session = await this.sessions.findById(lineage.activeSessionId);
          if (session && [WorkspaceSyncStatus.BLOCKED_ACTIVE, WorkspaceSyncStatus.SYNC_PENDING, WorkspaceSyncStatus.SYNCING].includes(session.syncStatus)) {
            await this.sessions.update(session.id, { syncStatus: WorkspaceSyncStatus.SYNC_PENDING });
            await this.coordinator.synchronizePending(lineage.id);
          }
        }
      } catch (error) {
        await this.pause(root.id, error instanceof Error ? error.message : String(error));
      }
    }
  }

  private async pause(rootId: string, reason: string): Promise<void> {
    await this.roots.update(rootId, { status: WorkspaceRootStatus.PAUSED, syncError: reason });
    this.logger.warn(`workspace root paused rootId="${rootId}": ${reason}`);
  }
}
