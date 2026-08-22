import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeEventRepository } from '../repositories/change-scope-event.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { ChangeSnapshotRepository } from '../repositories/change-snapshot.repository';
import { WorkspaceLeaseRepository } from '../repositories/workspace-lease.repository';

@Injectable()
export class ProjectChangeIndexService {
  constructor(
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    private readonly scopes: ChangeScopeRepository,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    private readonly snapshots: ChangeSnapshotRepository,
    private readonly leases: WorkspaceLeaseRepository,
    private readonly events: ChangeScopeEventRepository,
  ) {}

  async query(projectId: string) {
    const scopes = await this.scopes.findVisibleByProjectId(projectId);
    const taskIds = scopes.flatMap((scope) => (scope.taskId ? [scope.taskId] : []));
    const agentIds = scopes.flatMap((scope) => (scope.agentId ? [scope.agentId] : []));
    const tasks: TaskEntity[] = taskIds.length ? await this.tasks.find({ where: { id: In(taskIds) } }) : [];
    const agents: AgentEntity[] = agentIds.length ? await this.agents.find({ where: { id: In(agentIds) } }) : [];
    const taskById = new Map<string, TaskEntity>(tasks.map((task) => [task.id, task]));
    const agentById = new Map<string, AgentEntity>(agents.map((agent) => [agent.id, agent]));
    const summaries = await Promise.all(
      scopes.map(async (scope) => {
        const [snapshot, activeLeases, repositories] = await Promise.all([
          scope.latestSnapshotId ? this.snapshots.findById(scope.latestSnapshotId) : this.snapshots.findLatestByScopeId(scope.id),
          this.leases.findActiveByScopeId(scope.id),
          this.scopeRepositories.findByScopeId(scope.id),
        ]);
        const repositorySummaries = await Promise.all(
          repositories.map(async (repository) => {
            const repositorySnapshot = repository.latestSnapshotId
              ? await this.snapshots.findById(repository.latestSnapshotId)
              : await this.snapshots.findLatestByRepositoryId(repository.id);
            return {
              id: repository.id,
              repositoryId: repository.repositoryId,
              repositoryRelativePath: repository.repositoryRelativePath,
              workspacePath: repository.workspacePath,
              status: repository.status,
              freshness: repository.freshness,
              statusReason: repository.statusReason ?? null,
              snapshotId: repositorySnapshot?.id ?? null,
              changeVersion: repository.changeVersion,
              fileCount: repositorySnapshot?.changes?.length ?? 0,
              changedFiles: repositorySnapshot?.changedFiles ?? [],
            };
          }),
        );
        const task = scope.taskId ? taskById.get(scope.taskId) : null;
        const agent = scope.agentId ? agentById.get(scope.agentId) : null;
        return {
          id: scope.id,
          owner:
            scope.ownerKind === ChangeScopeOwnerKind.AGENCY_TASK
              ? { kind: ChangeScopeOwnerKind.AGENCY_TASK as const, taskId: scope.taskId as string }
              : {
                  kind: ChangeScopeOwnerKind.AGENT_RUN as const,
                  agentId: scope.agentId as string,
                  conversationId: scope.conversationId as string,
                  generationRunId: scope.generationRunId as string,
                },
          label:
            scope.ownerKind === ChangeScopeOwnerKind.AGENCY_TASK
              ? task?.input?.trim().slice(0, 80) || `Task ${scope.taskId?.slice(0, 8)}`
              : agent?.name || `Agente ${scope.agentId?.slice(0, 8)}`,
          status: scope.status,
          freshness: scope.freshness,
          statusReason: scope.statusReason ?? null,
          pendingFeedback: scope.pendingFeedback,
          changeVersion: scope.changeVersion,
          snapshotId: snapshot?.id ?? null,
          fileCount: repositorySummaries.length
            ? repositorySummaries.reduce((total, repository) => total + repository.fileCount, 0)
            : (snapshot?.changes?.length ?? 0),
          changedFiles: repositorySummaries.length
            ? repositorySummaries.flatMap((repository) =>
                repository.changedFiles.map((file) => [repository.repositoryRelativePath, file].filter(Boolean).join('/')),
              )
            : (snapshot?.changedFiles ?? []),
          repositories: repositorySummaries,
          activeAgents: activeLeases.map((lease) => ({ agentId: lease.agentId, stepId: lease.stepId ?? null, executionId: lease.executionId })),
          lastMeaningfulActivityAt: scope.lastMeaningfulActivityAt ?? scope.updatedAt,
          integrationEligibleAt: scope.integrationEligibleAt ?? null,
          workspacePath: scope.workspacePath ?? null,
          updatedAt: scope.updatedAt,
          readOnly: scope.status === ChangeScopeStatus.INTEGRATED,
        };
      }),
    );
    return {
      projectId,
      sequence: await this.events.lastSequence(projectId),
      reconciledAt: new Date(),
      scopes: summaries,
    };
  }

  async queryScopeDiff(scopeId: string) {
    const scope = await this.scopes.findById(scopeId);
    if (!scope) throw new Error(`Change scope ${scopeId} not found.`);
    const effectiveSnapshotId = scope.status === ChangeScopeStatus.INTEGRATED ? scope.integratedSnapshotId : scope.latestSnapshotId;
    const [snapshot, repositoryScopes] = await Promise.all([
      effectiveSnapshotId ? this.snapshots.findById(effectiveSnapshotId) : this.snapshots.findLatestByScopeId(scopeId),
      this.scopeRepositories.findByScopeId(scopeId),
    ]);
    const repositories = await Promise.all(
      repositoryScopes.map(async (repository) => {
        const repositorySnapshot = repository.latestSnapshotId
          ? await this.snapshots.findById(repository.latestSnapshotId)
          : await this.snapshots.findLatestByRepositoryId(repository.id);
        return {
          id: repository.id,
          repositoryId: repository.repositoryId,
          repositoryRelativePath: repository.repositoryRelativePath,
          snapshotId: repositorySnapshot?.id ?? null,
          changeVersion: repository.changeVersion,
          freshness: repository.freshness,
          status: repository.status,
          statusReason: repository.statusReason ?? null,
          changes: repositorySnapshot?.changes ?? [],
        };
      }),
    );
    return {
      scopeId,
      owner:
        scope.ownerKind === ChangeScopeOwnerKind.AGENCY_TASK
          ? { kind: ChangeScopeOwnerKind.AGENCY_TASK as const, taskId: scope.taskId as string }
          : {
              kind: ChangeScopeOwnerKind.AGENT_RUN as const,
              agentId: scope.agentId as string,
              conversationId: scope.conversationId as string,
              generationRunId: scope.generationRunId as string,
            },
      changeVersion: scope.changeVersion,
      snapshotId: snapshot?.id ?? null,
      freshness: scope.freshness,
      pendingFeedback: scope.pendingFeedback,
      changes: repositories.length ? repositories.flatMap((repository) => repository.changes) : (snapshot?.changes ?? []),
      repositories,
      readOnly: scope.status === ChangeScopeStatus.INTEGRATED,
    };
  }
}
