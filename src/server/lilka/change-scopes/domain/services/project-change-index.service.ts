import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import type { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeEventRepository } from '../repositories/change-scope-event.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { ChangeSnapshotRepository } from '../repositories/change-snapshot.repository';
import { WorkspaceLeaseRepository } from '../repositories/workspace-lease.repository';
import { isScopeIntegrated } from './change-scope-integration';
import {
  buildChangeScopeOwner,
  dedupeChangeScopeSummariesByOwner,
  normalizeActiveAgents,
  normalizeChangedFiles,
  normalizeScopeFreshness,
  normalizeScopeStatus,
} from './change-scope-response-normalizer';

@Injectable()
export class ProjectChangeIndexService {
  constructor(
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    private readonly scopes: ChangeScopeRepository,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    private readonly snapshots: ChangeSnapshotRepository,
    private readonly leases: WorkspaceLeaseRepository,
    private readonly events: ChangeScopeEventRepository,
  ) {}

  async query(projectId: string) {
    const scopes = await this.scopes.findVisibleByProjectId(projectId);
    const summaries = await this.buildSummaries(scopes);
    return {
      projectId,
      sequence: await this.events.lastSequence(projectId),
      reconciledAt: new Date(),
      scopes: dedupeChangeScopeSummariesByOwner(summaries).filter((summary) => !isScopeIntegrated(summary)),
    };
  }

  async queryOwnerScope(projectId: string, owner: { conversationId?: string | null; taskId?: string | null }) {
    const scopes = await this.scopes.findOwnerScopesByProject(projectId, owner);
    if (!scopes.length) return null;
    const summaries = await this.buildSummaries(scopes);
    return dedupeChangeScopeSummariesByOwner(summaries)[0] ?? null;
  }

  async queryScopeDiff(scopeId: string) {
    const scope = await this.scopes.findById(scopeId);
    if (!scope) throw new Error(`Change scope ${scopeId} not found.`);
    const owner = buildChangeScopeOwner(scope);
    const status = normalizeScopeStatus(scope.status);
    const freshness = normalizeScopeFreshness(scope.freshness);
    if (!owner || !status || !freshness) throw new Error(`Change scope ${scopeId} has invalid persisted metadata.`);
    const integrated = isScopeIntegrated(scope);
    const effectiveSnapshotId = integrated ? (scope.integratedSnapshotId ?? scope.latestSnapshotId) : scope.latestSnapshotId;
    const [snapshot, repositoryScopes] = await Promise.all([
      effectiveSnapshotId ? this.snapshots.findById(effectiveSnapshotId) : this.snapshots.findLatestByScopeId(scopeId),
      this.scopeRepositories.findByScopeId(scopeId),
    ]);
    const repositories = (
      await Promise.all(
        repositoryScopes.map(async (repository) => {
          const repositoryStatus = normalizeScopeStatus(repository.status);
          const repositoryFreshness = normalizeScopeFreshness(repository.freshness);
          if (!repositoryStatus || !repositoryFreshness) return null;

          const repositorySnapshot = repository.latestSnapshotId
            ? await this.snapshots.findById(repository.latestSnapshotId)
            : await this.snapshots.findLatestByRepositoryId(repository.id);
          return {
            id: repository.id,
            repositoryId: repository.repositoryId,
            repositoryRelativePath: repository.repositoryRelativePath,
            snapshotId: repositorySnapshot?.id ?? null,
            changeVersion: repository.changeVersion,
            freshness: repositoryFreshness,
            status: repositoryStatus,
            statusReason: repository.statusReason ?? null,
            changes: repositorySnapshot?.changes ?? [],
          };
        }),
      )
    ).filter((repository): repository is NonNullable<typeof repository> => repository !== null);
    return {
      scopeId,
      owner,
      changeVersion: scope.changeVersion,
      snapshotId: snapshot?.id ?? null,
      freshness,
      pendingFeedback: Boolean(scope.pendingFeedback),
      changes: repositories.length ? repositories.flatMap((repository) => repository.changes) : (snapshot?.changes ?? []),
      repositories,
      readOnly: integrated,
    };
  }

  private async buildSummaries(scopes: ChangeScopeEntity[]) {
    const taskIds = scopes.flatMap((scope) => (scope.taskId ? [scope.taskId] : []));
    const agentIds = scopes.flatMap((scope) => (scope.agentId ? [scope.agentId] : []));
    const tasks: TaskEntity[] = taskIds.length ? await this.tasks.find({ where: { id: In(taskIds) } }) : [];
    const agents: AgentEntity[] = agentIds.length ? await this.agents.find({ where: { id: In(agentIds) } }) : [];
    const lineageIds = scopes.flatMap((scope) => (scope.legacyLineageId ? [scope.legacyLineageId] : []));
    const lineages = lineageIds.length ? await this.lineages.find({ where: { id: In(lineageIds) } }) : [];
    const lineageById = new Map(lineages.map((lineage) => [lineage.id, lineage]));
    const taskById = new Map<string, TaskEntity>(tasks.map((task) => [task.id, task]));
    const agentById = new Map<string, AgentEntity>(agents.map((agent) => [agent.id, agent]));
    return (
      await Promise.all(
        scopes.map(async (scope) => {
          const owner = buildChangeScopeOwner(scope);
          const status = normalizeScopeStatus(scope.status);
          const freshness = normalizeScopeFreshness(scope.freshness);
          if (!owner || !status || !freshness) return null;

          const [snapshot, activeLeases, repositories] = await Promise.all([
            scope.latestSnapshotId ? this.snapshots.findById(scope.latestSnapshotId) : this.snapshots.findLatestByScopeId(scope.id),
            this.leases.findActiveByScopeId(scope.id),
            this.scopeRepositories.findByScopeId(scope.id),
          ]);
          const repositorySummaries = (
            await Promise.all(
              repositories.map(async (repository) => {
                const repositoryStatus = normalizeScopeStatus(repository.status);
                const repositoryFreshness = normalizeScopeFreshness(repository.freshness);
                if (!repositoryStatus || !repositoryFreshness) return null;

                const repositorySnapshot = repository.latestSnapshotId
                  ? await this.snapshots.findById(repository.latestSnapshotId)
                  : await this.snapshots.findLatestByRepositoryId(repository.id);
                const changedFiles = normalizeChangedFiles(repositorySnapshot?.changedFiles);
                return {
                  id: repository.id,
                  repositoryId: repository.repositoryId,
                  repositoryRelativePath: repository.repositoryRelativePath,
                  workspacePath: repository.workspacePath ?? null,
                  status: repositoryStatus,
                  freshness: repositoryFreshness,
                  statusReason: repository.statusReason ?? null,
                  snapshotId: repositorySnapshot?.id ?? null,
                  changeVersion: repository.changeVersion,
                  fileCount: repositorySnapshot?.changes?.length ?? 0,
                  changedFiles,
                };
              }),
            )
          ).filter((repository): repository is NonNullable<typeof repository> => repository !== null);
          const task = scope.taskId ? taskById.get(scope.taskId) : null;
          const agent = scope.agentId ? agentById.get(scope.agentId) : null;
          const snapshotChangedFiles = normalizeChangedFiles(snapshot?.changedFiles);
          const integrated = isScopeIntegrated(scope);
          return {
            id: scope.id,
            workspaceRootId: scope.legacyLineageId ? (lineageById.get(scope.legacyLineageId)?.workspaceRootId ?? null) : null,
            owner,
            label:
              owner.kind === ChangeScopeOwnerKind.AGENCY_TASK
                ? task?.input?.trim().slice(0, 80) || `Task ${owner.taskId.slice(0, 8)}`
                : agent?.name || `Agente ${owner.agentId.slice(0, 8)}`,
            status: integrated ? ChangeScopeStatus.INTEGRATED : status,
            freshness,
            statusReason: scope.statusReason ?? null,
            pendingFeedback: Boolean(scope.pendingFeedback),
            changeVersion: scope.changeVersion,
            snapshotId: snapshot?.id ?? null,
            fileCount: repositorySummaries.length
              ? repositorySummaries.reduce((total, repository) => total + repository.fileCount, 0)
              : (snapshot?.changes?.length ?? 0),
            changedFiles: repositorySummaries.length
              ? repositorySummaries.flatMap((repository) =>
                  repository.changedFiles.map((file) => [repository.repositoryRelativePath, file].filter(Boolean).join('/')),
                )
              : snapshotChangedFiles,
            repositories: repositorySummaries,
            activeAgents: normalizeActiveAgents(activeLeases),
            lastMeaningfulActivityAt: scope.lastMeaningfulActivityAt ?? scope.updatedAt,
            integrationEligibleAt: scope.integrationEligibleAt ?? null,
            integratedAt: scope.integratedAt ?? null,
            workspacePath: scope.workspacePath ?? null,
            updatedAt: scope.updatedAt,
            readOnly: integrated,
          };
        }),
      )
    ).filter((summary): summary is NonNullable<typeof summary> => summary !== null);
  }
}
