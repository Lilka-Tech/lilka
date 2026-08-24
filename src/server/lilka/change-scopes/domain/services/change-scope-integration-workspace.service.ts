import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { TaskRevisionExecutionStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { ChangeSnapshotRepository } from '../repositories/change-snapshot.repository';

@Injectable()
export class ChangeScopeIntegrationWorkspaceService {
  constructor(
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    private readonly snapshots: ChangeSnapshotRepository,
    private readonly git: WorkspaceGitService,
    private readonly workspaceLineages: WorkspaceLineageService,
  ) {}

  /** Commits uncommitted workspace edits so promotion can include snapshot paths. */
  async commitPendingWorkspaceChanges(scope: ChangeScopeEntity): Promise<void> {
    if (scope.workspaceDriver === 'hash_manifest' || !scope.legacyLineageId) return;

    const repositoryScopes = await this.scopeRepositories.findByScopeId(scope.id);
    const lineageIds = [
      ...new Set(
        [scope.legacyLineageId, ...repositoryScopes.map((repository) => repository.lineageId)].filter(
          (value): value is string => Boolean(value),
        ),
      ),
    ];
    const commitMessage = scope.conversationId
      ? `Lilka integrate ${scope.conversationId.slice(0, 8)}`
      : `Lilka integrate scope ${scope.id.slice(0, 8)}`;
    const syntheticTask = {
      id: scope.conversationId ? `conversation:${scope.conversationId}` : (scope.taskId ?? scope.id),
      projectId: scope.projectId,
      context: { currentPath: scope.repositoryPath },
    } as TaskEntity;

    for (const lineageId of lineageIds) {
      const lineage = await this.lineages.findOne({ where: { id: lineageId } });
      const worktreePath =
        lineage?.activeWorktreePath ?? (lineageId === scope.legacyLineageId ? scope.workspacePath : null) ?? repositoryScopes.find((repository) => repository.lineageId === lineageId)?.workspacePath;
      if (!worktreePath) continue;

      const gitState = await this.git.persistBranchChanges(worktreePath, commitMessage);
      if (!gitState.committed) continue;

      await this.workspaceLineages.recordRevision({
        task: syntheticTask,
        executionAttemptId: `integrate-commit:${scope.id}:${scope.changeVersion}:${lineageId}`,
        lineageId,
        baseSha: scope.baseSha,
        observedStartSha: lineage?.continuationHeadSha ?? scope.headSha ?? scope.baseSha,
        headSha: gitState.headSha,
        branch: lineage?.activeBranch ?? lineage?.destinationBranch ?? scope.destinationBranch,
        worktreePath,
        executionStatus: TaskRevisionExecutionStatus.COMPLETED,
        validationSummary: 'Pre-integration workspace commit.',
      });
    }
  }

  /** Writes integrated snapshot paths from the destination branch into the project worktree. */
  async materializeSnapshotPaths(scope: ChangeScopeEntity): Promise<void> {
    const paths = await this.snapshotPathsToMaterialize(scope);
    if (!paths.length) return;
    await this.git.materializePathsAtRef(scope.repositoryPath, scope.destinationBranch, paths);
  }

  /** Returns snapshot paths that are still absent from the destination branch after promotion. */
  async findMissingIntegratedPaths(scope: ChangeScopeEntity): Promise<string[]> {
    const paths = await this.snapshotPathsToMaterialize(scope);
    const missing: string[] = [];
    for (const file of paths) {
      if (!(await this.git.pathExistsAtRef(scope.repositoryPath, scope.destinationBranch, file))) {
        missing.push(file);
        continue;
      }
      if (!(await this.git.pathExistsOnDisk(scope.repositoryPath, file))) missing.push(file);
    }
    return missing;
  }

  private async snapshotPathsToMaterialize(scope: ChangeScopeEntity): Promise<string[]> {
    const snapshot = scope.latestSnapshotId
      ? await this.snapshots.findById(scope.latestSnapshotId)
      : await this.snapshots.findLatestByScopeId(scope.id);
    if (!snapshot?.changedFiles?.length) return [];

    const deletedPaths = new Set(
      (snapshot.changes ?? []).filter((change) => change.status === 'deleted').map((change) => change.path),
    );
    return snapshot.changedFiles.filter((file) => !deletedPaths.has(file));
  }
}
