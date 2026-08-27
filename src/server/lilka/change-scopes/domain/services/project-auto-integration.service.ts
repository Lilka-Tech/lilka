import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { isCompositeWorkspaceBundle } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { TaskRevisionExecutionStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceBundleRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-bundle.repository';
import { CompositeWorkspaceFilesService } from '@/server/lilka/workspace-lineages/domain/services/composite-workspace-files.service';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import type { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';
import { ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { ChangeScopeService } from './change-scope.service';

function resolveSpawnRootTaskId(taskId: string, tasksById: Map<string, TaskEntity>): string {
  let currentId = taskId;
  while (true) {
    const parentId = tasksById.get(currentId)?.spawnedByTaskId;
    if (!parentId || !tasksById.has(parentId)) return currentId;
    currentId = parentId;
  }
}

@Injectable()
export class ProjectAutoIntegrationService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    private readonly scopes: ChangeScopeRepository,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    readonly _changeScopes: ChangeScopeService,
    private readonly workspaceLineages: WorkspaceLineageService,
    private readonly git: WorkspaceGitService,
    private readonly rootIntegration: WorkspaceRootIntegrationCoordinatorService,
    @InjectPinoLogger(ProjectAutoIntegrationService.name) private readonly logger: PinoLogger,
    @Optional() private readonly workspaceBundles?: WorkspaceBundleRepository,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async onTaskCompleted(task: TaskEntity): Promise<void> {
    if (task.status !== TaskStatus.COMPLETED || !task.projectId || !task.agencyId) return;
    const project = await this.projects.findOne({ where: { id: task.projectId } });
    if (!project || isHomeProjectPath(project.localFolderPath)) return;

    const agencyTasks = await this.tasks.find({ where: { agencyId: task.agencyId, projectId: task.projectId } });
    const tasksById = new Map(agencyTasks.map((item) => [item.id, item]));
    const rootTaskId = resolveSpawnRootTaskId(task.id, tasksById);
    const rootTask = tasksById.get(rootTaskId);
    if (!rootTask) return;

    const scope = await this.scopes.findByTaskId(rootTaskId);
    if (!scope?.legacyLineageId) return;
    if (scope.pendingFeedback || scope.status === ChangeScopeStatus.INTEGRATED || scope.status === ChangeScopeStatus.INTEGRATING) return;

    try {
      await this.rootIntegration.integrateLatestLineage(scope.legacyLineageId);
      this.logger.info(`auto-integrated agency task unit taskId="${task.id}" rootTaskId="${rootTaskId}" scopeId="${scope.id}"`);
    } catch (error) {
      this.logger.warn(`auto-integrate failed rootTaskId="${rootTaskId}" scopeId="${scope.id}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async onScopeSnapshotCaptured(scope: ChangeScopeEntity, snapshot: ChangeSnapshotEntity): Promise<void> {
    if (scope.ownerKind !== ChangeScopeOwnerKind.AGENT_RUN) return;
    if (scope.workspaceDriver === 'hash_manifest') return;
    if (!scope.projectId || !scope.conversationId || !scope.legacyLineageId) return;
    if (scope.pendingFeedback || scope.status === ChangeScopeStatus.INTEGRATED || scope.status === ChangeScopeStatus.INTEGRATING) return;
    if (!snapshot.changedFiles?.length) return;

    const project = await this.projects.findOne({ where: { id: scope.projectId } });
    if (!project || isHomeProjectPath(project.localFolderPath)) return;

    try {
      await this.syncConversationScope(scope);
      this.logger.info(`live-synced conversation scopeId="${scope.id}" conversationId="${scope.conversationId}"`);
    } catch (error) {
      this.logger.warn(`live-sync failed scopeId="${scope.id}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async syncConversationScope(scope: ChangeScopeEntity): Promise<void> {
    const repositoryScopes = await this.scopeRepositories.findByScopeId(scope.id);
    const lineageIds = [
      ...new Set([scope.legacyLineageId, ...repositoryScopes.map((repository) => repository.lineageId)].filter((value): value is string => Boolean(value))),
    ];
    const syntheticTask = {
      id: `conversation:${scope.conversationId}`,
      projectId: scope.projectId,
      context: { currentPath: scope.workspacePath ?? undefined },
    } as TaskEntity;
    const commitMessage = `Lilka live sync ${scope.conversationId?.slice(0, 8)}`;
    const persist = this.git.persistBranchChanges.bind(this.git);

    for (const lineageId of lineageIds) {
      const lineage = await this.lineages.findOne({ where: { id: lineageId } });
      if (!lineage?.activeWorktreePath) continue;
      const gitState = await persist(lineage.activeWorktreePath, commitMessage);
      if (!gitState.committed) continue;
      const revision = await this.workspaceLineages.recordRevision({
        task: syntheticTask,
        executionAttemptId: `live-sync:${scope.id}:${scope.changeVersion}:${lineageId}`,
        lineageId,
        baseSha: scope.baseSha,
        observedStartSha: lineage.continuationHeadSha,
        headSha: gitState.headSha,
        branch: lineage.activeBranch ?? lineage.destinationBranch,
        worktreePath: lineage.activeWorktreePath,
        executionStatus: TaskRevisionExecutionStatus.COMPLETED,
        validationSummary: 'Live sync to destination repository.',
      });
      const result = await this.rootIntegration.integrateRevision(revision.id);
      if (!result.promoted) throw new Error(result.error ?? `Live sync promotion failed for revision ${revision.id}.`);
    }

    const workspaceBundleId = repositoryScopes.find((repository) => repository.workspaceBundleId)?.workspaceBundleId;
    const synthetic = repositoryScopes.find((repository) => repository.repositoryId === '__workspace_files__');
    if (workspaceBundleId && synthetic?.workspacePath && this.workspaceBundles && this.workspaceFiles) {
      const bundle = await this.workspaceBundles.findById(workspaceBundleId);
      if (bundle?.activeCompositeRootPath && isCompositeWorkspaceBundle(bundle)) {
        await persist(synthetic.workspacePath, commitMessage);
        await this.workspaceFiles.promote({ projectRoot: bundle.sourceRootPath, workspaceRoot: bundle.activeCompositeRootPath });
      }
    }
  }
}
