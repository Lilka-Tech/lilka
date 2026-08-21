import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import { WorkspaceLeaseEntity } from '../entities/workspace-lease.entity';
import { ChangeScopeEventType, ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus, WorkspaceLeaseMode } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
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
    private readonly leases: WorkspaceLeaseRepository,
    @InjectRepository(WorkspaceLineageEntity) private readonly lineages: Repository<WorkspaceLineageEntity>,
    private readonly workspaceLineages: WorkspaceLineageService,
    private readonly events: ChangeScopeEventService,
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
  }): Promise<ChangeScopeEntity> {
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
      const result = await this.workspaceLineages.integrateNow(scope.legacyLineageId);
      const status = result.promoted ? ChangeScopeStatus.INTEGRATED : ChangeScopeStatus.CONFLICTED;
      await this.scopes.update(scopeId, {
        status,
        statusReason: result.error ?? null,
        integratedSnapshotId: result.promoted ? scope.latestSnapshotId : null,
        integratedAt: result.promoted ? new Date() : null,
        integrationEligibleAt: null,
      });
      await this.events.publish({
        projectId: scope.projectId,
        scopeId,
        type: result.promoted ? ChangeScopeEventType.INTEGRATION_COMPLETED : ChangeScopeEventType.INTEGRATION_CONFLICTED,
        idempotencyKey: `integration-result:${scopeId}:${result.revision.id}`,
        payload: { promoted: result.promoted, revisionId: result.revision.id, error: result.error ?? null },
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
