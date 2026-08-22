import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { isCompositeWorkspaceBundle } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { WorkspaceBundleRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-bundle.repository';
import { CompositeWorkspaceFilesService } from '@/server/lilka/workspace-lineages/domain/services/composite-workspace-files.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeRepositoryEntity } from '../entities/change-scope-repository.entity';
import { WorkspaceLeaseEntity } from '../entities/workspace-lease.entity';
import { ChangeScopeEventType, ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus, WorkspaceLeaseMode } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { WorkspaceLeaseRepository } from '../repositories/workspace-lease.repository';
import { ChangeScopeEventService } from './change-scope-event.service';

export type EffectiveChangeScopeWorkspace = {
  scope: ChangeScopeEntity;
  workspacePath: string;
  repositoryPath: string;
  baseSha: string;
};

@Injectable()
export class ChangeScopeService {
  constructor(
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    private readonly scopes: ChangeScopeRepository,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    private readonly leases: WorkspaceLeaseRepository,
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    private readonly workspaceLineages: WorkspaceLineageService,
    private readonly events: ChangeScopeEventService,
    @Optional() private readonly workspaceBundles?: WorkspaceBundleRepository,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async ensureAgencyTaskScope(taskId: string): Promise<ChangeScopeEntity> {
    const existing = await this.scopes.findByTaskId(taskId);
    if (existing) return existing;
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task?.agencyId) throw new Error(`Task ${taskId} is not owned by an agency.`);
    if (!task.projectId) throw new Error(`Task ${taskId} has no project.`);
    const lineage = task.workspaceLineageId ? await this.lineages.findOne({ where: { id: task.workspaceLineageId } }) : null;
    const workspacePath = lineage?.activeWorktreePath ?? task.worktreePath ?? task.context?.currentPath ?? null;
    const repositoryPath = lineage?.repositoryPath ?? task.context?.currentPath ?? task.worktreePath ?? null;
    const baseSha = lineage?.baseSha ?? task.workspaceBaseSha ?? task.worktreeHeadSha ?? null;
    if (!workspacePath || !repositoryPath || !baseSha)
      throw new Error(`Task ${taskId} does not have a prepared workspace yet; create its scope after workspace preparation.`);
    return this.createScope({
      projectId: task.projectId,
      ownerKind: ChangeScopeOwnerKind.AGENCY_TASK,
      taskId: task.id,
      repositoryPath,
      destinationBranch: lineage?.destinationBranch ?? task.worktreeBaseBranch ?? 'HEAD',
      baseSha,
      headSha: lineage?.continuationHeadSha ?? task.worktreeHeadSha ?? baseSha,
      workspacePath,
      legacyLineageId: lineage?.id ?? null,
    });
  }

  async ensureAgentRunScope(input: {
    projectId: string;
    agentId: string;
    conversationId: string;
    generationRunId: string;
    repositoryPath: string;
    destinationBranch: string;
    baseSha: string;
    headSha?: string | null;
    workspacePath: string;
    legacyLineageId?: string | null;
    workspaceDriver?: string;
  }): Promise<ChangeScopeEntity> {
    // Reuse existing scope for this conversation (accumulate changes across messages)
    const existingForConversation = await this.scopes.findActiveByConversationId(input.conversationId);
    if (existingForConversation) {
      const updated = await this.scopes.update(existingForConversation.id, {
        generationRunId: input.generationRunId,
        lastMeaningfulActivityAt: new Date(),
      });
      return updated ?? existingForConversation;
    }
    const existing = await this.scopes.findByGenerationRunId(input.generationRunId);
    if (existing) return existing;
    return this.createScope({ ...input, ownerKind: ChangeScopeOwnerKind.AGENT_RUN });
  }

  async attachTaskWorkspace(input: {
    taskId: string;
    projectId: string;
    repositoryPath: string;
    destinationBranch: string;
    baseSha: string;
    headSha?: string | null;
    workspacePath: string;
    legacyLineageId?: string | null;
  }): Promise<ChangeScopeEntity> {
    const existing = await this.scopes.findByTaskId(input.taskId);
    if (!existing)
      return this.createScope({
        ...input,
        ownerKind: ChangeScopeOwnerKind.AGENCY_TASK,
      });
    const updated = await this.scopes.update(existing.id, {
      projectId: input.projectId,
      repositoryPath: input.repositoryPath,
      destinationBranch: input.destinationBranch,
      baseSha: input.baseSha,
      headSha: input.headSha ?? existing.headSha,
      workspacePath: input.workspacePath,
      legacyLineageId: input.legacyLineageId ?? existing.legacyLineageId,
      status: ChangeScopeStatus.ACTIVE,
      freshness: ChangeScopeFreshness.RECONCILING,
      lastMeaningfulActivityAt: new Date(),
    });
    if (!updated) throw new Error(`Change scope ${existing.id} disappeared while attaching task workspace.`);
    return updated;
  }

  /** Registers one immutable repository identity under a logical task/run scope. */
  async attachRepositoryWorkspace(
    scopeId: string,
    input: Pick<ChangeScopeRepositoryEntity, 'repositoryId' | 'repositoryRelativePath' | 'repositoryPath' | 'workspacePath' | 'destinationBranch' | 'baseSha'> &
      Partial<
        Pick<ChangeScopeRepositoryEntity, 'workspaceBundleId' | 'lineageId' | 'workspaceSessionId' | 'headSha' | 'status' | 'freshness' | 'statusReason'>
      >,
  ): Promise<ChangeScopeRepositoryEntity> {
    await this.requireScope(scopeId);
    const existing = await this.scopeRepositories.findByScopeAndRepository(scopeId, input.repositoryId);
    if (existing) {
      const updated = await this.scopeRepositories.update(existing.id, input);
      if (!updated) throw new Error(`Repository scope ${existing.id} disappeared while attaching workspace.`);
      return updated;
    }
    return this.scopeRepositories.create({
      ...input,
      scopeId,
      headSha: input.headSha ?? input.baseSha,
      status: input.status ?? ChangeScopeStatus.ACTIVE,
      freshness: input.freshness ?? ChangeScopeFreshness.RECONCILING,
    });
  }

  async markRepositoryFilesystemChanged(
    scopeId: string,
    repositoryId: string,
    changedPaths: string[],
    observedAt = new Date(),
  ): Promise<ChangeScopeRepositoryEntity> {
    const repository = await this.scopeRepositories.findByScopeAndRepository(scopeId, repositoryId);
    if (!repository) throw new Error(`Repository ${repositoryId} is not attached to change scope ${scopeId}.`);
    const updated = await this.scopeRepositories.recordFilesystemChange(repository.id, {
      freshness: ChangeScopeFreshness.RECONCILING,
      status: ChangeScopeStatus.ACTIVE,
      statusReason: null,
    });
    if (!updated) throw new Error(`Repository scope ${repository.id} disappeared while recording filesystem changes.`);
    await this.recordScopeFilesystemChanged(
      scopeId,
      changedPaths.map((changedPath) => `${repository.repositoryRelativePath}/${changedPath}`.replace(/^\.\//u, '')),
      observedAt,
    );
    return updated;
  }

  async openLease(input: {
    scopeId: string;
    executionId: string;
    agentId: string;
    stepId?: string | null;
    attemptId: string;
    mode?: WorkspaceLeaseMode;
  }): Promise<WorkspaceLeaseEntity> {
    const existing = await this.leases.findByExecution(input.scopeId, input.executionId, input.attemptId);
    if (existing && !existing.releasedAt) return existing;
    const scope = await this.requireScope(input.scopeId);
    const now = new Date();
    const lease = existing
      ? await this.leases.update(existing.id, { heartbeatAt: now, releasedAt: null, mode: input.mode ?? WorkspaceLeaseMode.WRITE })
      : await this.leases.create({ ...input, mode: input.mode ?? WorkspaceLeaseMode.WRITE, startedAt: now, heartbeatAt: now });
    if (!lease) throw new Error(`Unable to open workspace lease for scope ${input.scopeId}.`);
    await this.scopes.update(scope.id, {
      status: ChangeScopeStatus.ACTIVE,
      freshness: ChangeScopeFreshness.RECONCILING,
      lastMeaningfulActivityAt: now,
      integrationEligibleAt: null,
    });
    await this.events.publish({
      projectId: scope.projectId,
      scopeId: scope.id,
      type: ChangeScopeEventType.LEASE_OPENED,
      idempotencyKey: `lease-opened:${lease.id}:${lease.startedAt.toISOString()}`,
      payload: { leaseId: lease.id, executionId: lease.executionId, agentId: lease.agentId, stepId: lease.stepId ?? null },
      occurredAt: now,
    });
    return lease;
  }

  async closeLease(scopeId: string, executionId: string, attemptId: string): Promise<WorkspaceLeaseEntity | null> {
    const lease = await this.leases.findByExecution(scopeId, executionId, attemptId);
    if (!lease || lease.releasedAt) return lease;
    const scope = await this.requireScope(scopeId);
    const now = new Date();
    const updated = await this.leases.update(lease.id, { releasedAt: now, heartbeatAt: now });
    const active = await this.leases.findActiveByScopeId(scopeId);
    await this.scopes.update(scopeId, {
      status: active.length ? ChangeScopeStatus.ACTIVE : ChangeScopeStatus.QUIESCENT,
      lastMeaningfulActivityAt: now,
    });
    await this.events.publish({
      projectId: scope.projectId,
      scopeId,
      type: ChangeScopeEventType.LEASE_CLOSED,
      idempotencyKey: `lease-closed:${lease.id}`,
      payload: { leaseId: lease.id, activeLeaseCount: active.length },
      occurredAt: now,
    });
    return updated;
  }

  async markFilesystemChanged(scopeId: string, changedPaths: string[], observedAt = new Date()): Promise<ChangeScopeEntity> {
    const repositories = await this.scopeRepositories.findByScopeId(scopeId);
    if (repositories.length) {
      const normalizedPaths = changedPaths.map((changedPath) => changedPath.replaceAll('\\', '/').replace(/^\.\//u, ''));
      const gitPrefixes = repositories
        .filter((repository) => repository.repositoryId !== '__workspace_files__')
        .map((repository) => repository.repositoryRelativePath.replaceAll('\\', '/').replace(/^\.\/?$/u, ''))
        .filter(Boolean);
      const affected =
        normalizedPaths.length === 0
          ? repositories
          : repositories.filter((repository) => {
              if (repository.repositoryId === '__workspace_files__') {
                return normalizedPaths.some((changedPath) => !gitPrefixes.some((prefix) => changedPath === prefix || changedPath.startsWith(`${prefix}/`)));
              }
              const prefix = repository.repositoryRelativePath.replaceAll('\\', '/').replace(/^\.\/?$/u, '');
              return prefix.length > 0 && normalizedPaths.some((changedPath) => changedPath === prefix || changedPath.startsWith(`${prefix}/`));
            });
      await Promise.all(
        affected.map((repository) =>
          this.scopeRepositories.recordFilesystemChange(repository.id, {
            freshness: ChangeScopeFreshness.RECONCILING,
            status: ChangeScopeStatus.ACTIVE,
            statusReason: null,
          }),
        ),
      );
    }
    return this.recordScopeFilesystemChanged(scopeId, changedPaths, observedAt);
  }

  private async recordScopeFilesystemChanged(scopeId: string, changedPaths: string[], observedAt: Date): Promise<ChangeScopeEntity> {
    const scope = await this.requireScope(scopeId);
    const updated = await this.scopes.recordFilesystemChange(scopeId, {
      freshness: ChangeScopeFreshness.RECONCILING,
      status: ChangeScopeStatus.ACTIVE,
      lastMeaningfulActivityAt: observedAt,
      integrationEligibleAt: null,
    });
    if (!updated) throw new Error(`Change scope ${scopeId} disappeared while recording filesystem changes.`);
    await this.events.publish({
      projectId: scope.projectId,
      scopeId,
      type: ChangeScopeEventType.FILESYSTEM_CHANGED,
      idempotencyKey: `filesystem:${scopeId}:${updated.changeVersion}`,
      payload: { changeVersion: updated.changeVersion, changedPaths },
      occurredAt: observedAt,
    });
    return updated;
  }

  async setPendingFeedback(scopeId: string, pending: boolean): Promise<ChangeScopeEntity> {
    const scope = await this.requireScope(scopeId);
    if (scope.legacyLineageId) await this.workspaceLineages.setPendingFeedback(scope.legacyLineageId, pending);
    const now = new Date();
    const updated = await this.scopes.update(scopeId, {
      pendingFeedback: pending,
      status: pending ? ChangeScopeStatus.REVIEW_PENDING : ChangeScopeStatus.QUIESCENT,
      integrationEligibleAt: pending ? null : new Date(now.getTime() + 30_000),
      lastMeaningfulActivityAt: now,
      statusReason: null,
    });
    if (!updated) throw new Error(`Change scope ${scopeId} disappeared while updating review feedback.`);
    await this.events.publish({
      projectId: scope.projectId,
      scopeId,
      type: pending ? ChangeScopeEventType.REVIEW_FEEDBACK_ADDED : ChangeScopeEventType.REVIEW_FEEDBACK_RESOLVED,
      idempotencyKey: `review-feedback:${scopeId}:${pending}:${now.getTime()}`,
      payload: { pending },
      occurredAt: now,
    });
    return updated;
  }

  async deferIntegration(scopeId: string): Promise<ChangeScopeEntity> {
    const scope = await this.requireScope(scopeId);
    const now = new Date();
    if (scope.legacyLineageId) await this.workspaceLineages.deferPromotion(scope.legacyLineageId, now);
    const updated = await this.scopes.update(scopeId, {
      status: ChangeScopeStatus.INTEGRATION_PENDING,
      integrationEligibleAt: new Date(now.getTime() + 30_000),
      statusReason: null,
    });
    if (!updated) throw new Error(`Change scope ${scopeId} disappeared while deferring integration.`);
    await this.events.publish({
      projectId: scope.projectId,
      scopeId,
      type: ChangeScopeEventType.INTEGRATION_SCHEDULED,
      idempotencyKey: `integration-deferred:${scopeId}:${now.getTime()}`,
      payload: { integrationEligibleAt: updated.integrationEligibleAt?.toISOString() ?? null },
      occurredAt: now,
    });
    return updated;
  }

  async integrateNow(scopeId: string) {
    const scope = await this.requireScope(scopeId);
    if (!scope.legacyLineageId) throw new Error(`Change scope ${scopeId} has no integration lineage.`);
    if (scope.pendingFeedback) throw new Error(`Change scope ${scopeId} has pending review feedback.`);
    const now = new Date();
    await this.scopes.update(scopeId, { status: ChangeScopeStatus.INTEGRATING, statusReason: null });
    await this.events.publish({
      projectId: scope.projectId,
      scopeId,
      type: ChangeScopeEventType.INTEGRATION_STARTED,
      idempotencyKey: `integration-started:${scopeId}:${now.getTime()}`,
      occurredAt: now,
    });
    try {
      const repositoryScopes = await this.scopeRepositories.findByScopeId(scopeId);
      const lineageIds = [...new Set(repositoryScopes.map((repository) => repository.lineageId).filter((value): value is string => Boolean(value)))];
      if (!lineageIds.includes(scope.legacyLineageId)) lineageIds.unshift(scope.legacyLineageId);
      const results: Awaited<ReturnType<WorkspaceLineageService['integrateNow']>>[] = [];
      // A composite manual integration is one recoverable operation. Keep every
      // worktree until all repository refs and workspace files have succeeded;
      // a retry can then reconcile already-promoted revisions idempotently.
      for (const lineageId of lineageIds) results.push(await this.workspaceLineages.integrateNow(lineageId, { cleanup: false }));
      const failed = results.find((result) => !result.promoted);
      const result = failed ?? results[0];
      if (!result) throw new Error(`Change scope ${scopeId} has no repository revisions to integrate.`);
      if (!failed) {
        const workspaceBundleId = repositoryScopes.find((repository) => repository.workspaceBundleId)?.workspaceBundleId;
        const synthetic = repositoryScopes.find((repository) => repository.repositoryId === '__workspace_files__');
        if (workspaceBundleId && synthetic && this.workspaceBundles && this.workspaceFiles) {
          const bundle = await this.workspaceBundles.findById(workspaceBundleId);
          if (!bundle?.activeCompositeRootPath) throw new Error(`Workspace bundle ${workspaceBundleId} has no active composite root.`);
          if (isCompositeWorkspaceBundle(bundle)) {
            await this.workspaceFiles.promote({ projectRoot: bundle.sourceRootPath, workspaceRoot: bundle.activeCompositeRootPath });
          }
        }
        for (const lineageId of lineageIds) await this.workspaceLineages.cleanupLineage(lineageId);
      }
      const status = !failed ? ChangeScopeStatus.INTEGRATED : ChangeScopeStatus.CONFLICTED;
      await this.scopes.update(scopeId, {
        status,
        statusReason: failed?.error ?? null,
        integratedSnapshotId: !failed ? scope.latestSnapshotId : null,
        integratedAt: !failed ? new Date() : null,
        integrationEligibleAt: null,
      });
      await this.events.publish({
        projectId: scope.projectId,
        scopeId,
        type: !failed ? ChangeScopeEventType.INTEGRATION_COMPLETED : ChangeScopeEventType.INTEGRATION_CONFLICTED,
        idempotencyKey: `integration-result:${scopeId}:${result.revision.id}`,
        payload: { promoted: !failed, revisionId: result.revision.id, error: failed?.error ?? null, memberCount: results.length },
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.scopes.update(scopeId, { status: ChangeScopeStatus.FAILED, statusReason: message, integrationEligibleAt: null });
      throw error;
    }
  }

  async requireScope(id: string): Promise<ChangeScopeEntity> {
    const scope = await this.scopes.findById(id);
    if (!scope) throw new Error(`Change scope ${id} not found.`);
    return scope;
  }

  private async createScope(
    input: Partial<ChangeScopeEntity> & Pick<ChangeScopeEntity, 'projectId' | 'ownerKind' | 'repositoryPath' | 'destinationBranch' | 'baseSha'>,
  ) {
    const now = new Date();
    const scope = await this.scopes.create({
      ...input,
      status: ChangeScopeStatus.ACTIVE,
      freshness: ChangeScopeFreshness.RECONCILING,
      lastMeaningfulActivityAt: now,
    });
    await this.events.publish({
      projectId: scope.projectId,
      scopeId: scope.id,
      type: ChangeScopeEventType.SCOPE_READY,
      idempotencyKey: `scope-ready:${scope.id}`,
      payload: { ownerKind: scope.ownerKind, taskId: scope.taskId ?? null, agentId: scope.agentId ?? null },
      occurredAt: now,
    });
    return scope;
  }
}
