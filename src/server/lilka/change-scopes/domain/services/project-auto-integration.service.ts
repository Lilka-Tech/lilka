import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { TigSessionProvisioningService } from '@/server/lilka/tig/domain/services/tig-session-provisioning.service';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import type { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';
import { ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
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
    private readonly scopes: ChangeScopeRepository,
    readonly _changeScopes: ChangeScopeService,
    @InjectPinoLogger(ProjectAutoIntegrationService.name) private readonly logger: PinoLogger,
    private readonly tigSessions: TigSessionProvisioningService,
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
    if (!scope?.tigRootId || !scope.tigSessionId) return;
    if (scope.pendingFeedback || scope.status === ChangeScopeStatus.INTEGRATED || scope.status === ChangeScopeStatus.INTEGRATING) return;

    try {
      await this.tigSessions.captureScopeAndIntegrate(scope.id, `task-completed:${task.id}`);
      this.logger.info(`auto-integrated agency task unit taskId="${task.id}" rootTaskId="${rootTaskId}" scopeId="${scope.id}"`);
    } catch (error) {
      this.logger.warn(`auto-integrate failed rootTaskId="${rootTaskId}" scopeId="${scope.id}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async onScopeSnapshotCaptured(scope: ChangeScopeEntity, snapshot: ChangeSnapshotEntity): Promise<void> {
    if (scope.ownerKind !== ChangeScopeOwnerKind.AGENT_RUN) return;
    if (scope.workspaceDriver === 'hash_manifest') return;
    if (!scope.projectId || !scope.conversationId || !scope.tigRootId || !scope.tigSessionId) return;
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
    await this.tigSessions.captureScopeAndIntegrate(scope.id, `live-sync:${scope.id}:${scope.changeVersion}`);
  }
}
