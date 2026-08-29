import { readFile, writeFile } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import { ChangeScopeRepositoryEntity } from '../entities/change-scope-repository.entity';
import { WorkspaceLeaseEntity } from '../entities/workspace-lease.entity';
import { ChangeScopeEventType, ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus, WorkspaceLeaseMode } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { WorkspaceLeaseRepository } from '../repositories/workspace-lease.repository';
import { ChangeScopeEventService } from './change-scope-event.service';
import { isScopeIntegrated } from './change-scope-integration';
import { resolveScopeWorkspaceFilePath } from './change-scope-workspace-path';
import { TigReadinessService } from '@/server/lilka/tig/domain/services/tig-readiness.service';
import { TigSessionProvisioningService } from '@/server/lilka/tig/domain/services/tig-session-provisioning.service';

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
    private readonly events: ChangeScopeEventService,
    private readonly tigReadiness: TigReadinessService,
    private readonly tigSessions: TigSessionProvisioningService,
  ) {}

  async ensureAgencyTaskScope(taskId: string): Promise<ChangeScopeEntity> {
    const existing = await this.scopes.findByTaskId(taskId);
    if (existing) return existing;
    const task = await this.tasks.findOne({ where: { id: taskId } });
    if (!task?.agencyId) throw new Error(`Task ${taskId} is not owned by an agency.`);
    if (!task.projectId) throw new Error(`Task ${taskId} has no project.`);
    const workspacePath = task.worktreePath ?? task.context?.currentPath ?? null;
    const repositoryPath = task.context?.currentPath ?? task.worktreePath ?? null;
    const baseSha = task.workspaceBaseSha ?? task.worktreeHeadSha ?? null;
    if (!workspacePath || !repositoryPath || !baseSha)
      throw new Error(`Task ${taskId} does not have a prepared workspace yet; create its scope after workspace preparation.`);
    return this.createScope({
      projectId: task.projectId,
      ownerKind: ChangeScopeOwnerKind.AGENCY_TASK,
      taskId: task.id,
      repositoryPath,
      destinationBranch: task.worktreeBaseBranch ?? 'HEAD',
      baseSha,
      headSha: task.worktreeHeadSha ?? baseSha,
      workspacePath,
      tigRootId: task.tigRootId,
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
    tigRootId: string;
    workspaceDriver?: string;
  }): Promise<ChangeScopeEntity> {
    // Reuse existing scope for this conversation (accumulate changes across messages)
    const existingForConversation = await this.scopes.findActiveByConversationId(input.conversationId);
    if (existingForConversation) {
      const updated = await this.syncScopeWithWorkspace(existingForConversation, {
        ...input,
        generationRunId: input.generationRunId,
      });
      return updated;
    }
    const existing = await this.scopes.findByGenerationRunId(input.generationRunId);
    if (existing) return existing;
    return this.createScope({ ...input, ownerKind: ChangeScopeOwnerKind.AGENT_RUN });
  }

  async createUserTerminalScope(input: {
    terminalSessionId: string; projectId: string; tigRootId: string; repositoryPath: string;
    workspacePath: string; baseSha: string; gitHeadSha?: string | null;
  }): Promise<ChangeScopeEntity> {
    return this.createScope({
      projectId: input.projectId,
      ownerKind: ChangeScopeOwnerKind.USER_TERMINAL,
      terminalSessionId: input.terminalSessionId,
      repositoryPath: input.repositoryPath,
      destinationBranch: 'HEAD',
      baseSha: input.baseSha,
      headSha: input.gitHeadSha ?? input.baseSha,
      gitHeadSha: input.gitHeadSha ?? null,
      workspacePath: input.workspacePath,
      tigRootId: input.tigRootId,
      workspaceDriver: 'tig_terminal_bundle',
    });
  }

  async attachTaskWorkspace(input: {
    taskId: string;
    projectId: string;
    repositoryPath: string;
    destinationBranch: string;
    baseSha: string;
    headSha?: string | null;
    workspacePath: string;
    tigRootId: string;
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
      tigRootId: input.tigRootId,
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
      const updated = await this.scopeRepositories.update(existing.id, this.buildRepositoryWorkspacePatch(existing, input));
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
    const scope = await this.requireScope(scopeId);
    if (isScopeIntegrated(scope)) return scope;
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
    if (isScopeIntegrated(scope)) return scope;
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
    const now = new Date();
    const updated = await this.scopes.update(scopeId, {
      pendingFeedback: pending,
      status: pending ? ChangeScopeStatus.REVIEW_PENDING : ChangeScopeStatus.QUIESCENT,
      integrationEligibleAt: null,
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
    const updated = await this.scopes.update(scopeId, {
      status: ChangeScopeStatus.INTEGRATION_PENDING,
      integrationEligibleAt: null,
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
    if (!scope.tigRootId || !scope.tigSessionId) throw new Error(`Change scope ${scopeId} não possui sessão TIG.`);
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
      const results = await this.tigSessions.captureScopeAndIntegrate(scopeId, `manual-integration:${scopeId}`);
      if (!results.length) throw new Error(`Change scope ${scopeId} não possui membros TIG para integrar.`);
      const conflicted = results.some(({ result }) => result.conflicted);
      const status = conflicted ? ChangeScopeStatus.CONFLICTED : ChangeScopeStatus.INTEGRATED;
      await this.scopes.update(scopeId, {
        status,
        statusReason: conflicted ? 'Conflito ao integrar checkpoint TIG.' : null,
        integratedSnapshotId: !conflicted ? scope.latestSnapshotId : null,
        integratedAt: !conflicted ? new Date() : null,
        integrationEligibleAt: null,
        workspacePath: conflicted ? scope.workspacePath : null,
      });
      if (!conflicted) {
        await Promise.all(
          repositoryScopes.map((repositoryScope) =>
            this.scopeRepositories.update(repositoryScope.id, {
              status: ChangeScopeStatus.INTEGRATED,
              workspacePath: null,
              statusReason: null,
            }),
          ),
        );
        await this.abandonSupersededOwnerScopes(scope);
      }
      await this.events.publish({
        projectId: scope.projectId,
        scopeId,
        type: conflicted ? ChangeScopeEventType.INTEGRATION_CONFLICTED : ChangeScopeEventType.INTEGRATION_COMPLETED,
        idempotencyKey: `tig-integration-result:${scopeId}:${now.getTime()}`,
        payload: { integrated: !conflicted, memberCount: results.length },
      });
      if (conflicted) throw new Error('Conflito ao integrar checkpoint TIG.');
      return results;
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

  /** Reads a pending workspace file through the change-scope boundary (outside project folder). */
  async readScopeWorkspaceFile(input: { scopeId: string; normalizedPath: string }): Promise<{ content: string }> {
    const scope = await this.requireScope(input.scopeId);
    if (isScopeIntegrated(scope)) throw new Error('Este workspace já foi integrado e não pode ser editado.');
    const repositories = await this.scopeRepositories.findByScopeId(scope.id);
    const absolutePath = resolveScopeWorkspaceFilePath(scope, repositories, input.normalizedPath);
    const content = await readFile(absolutePath, 'utf8');
    return { content };
  }

  /** Writes a pending workspace file and refreshes scope change tracking. */
  async writeScopeWorkspaceFile(input: { scopeId: string; normalizedPath: string; content: string }): Promise<ChangeScopeEntity> {
    const scope = await this.requireScope(input.scopeId);
    if (isScopeIntegrated(scope)) throw new Error('Este workspace já foi integrado e não pode ser editado.');
    const repositories = await this.scopeRepositories.findByScopeId(scope.id);
    const absolutePath = resolveScopeWorkspaceFilePath(scope, repositories, input.normalizedPath);
    await writeFile(absolutePath, input.content, 'utf8');
    return this.markFilesystemChanged(scope.id, [input.normalizedPath]);
  }

  /** Copies a file from one pending workspace to another so the user can resolve path overlaps manually. */
  async adoptWorkspaceFileVersion(input: { targetScopeId: string; sourceScopeId: string; normalizedPath: string }): Promise<ChangeScopeEntity> {
    const [target, source] = await Promise.all([this.requireScope(input.targetScopeId), this.requireScope(input.sourceScopeId)]);
    if (target.projectId !== source.projectId) throw new Error('Os workspaces precisam pertencer ao mesmo projeto.');
    const [targetRepositories, sourceRepositories] = await Promise.all([
      this.scopeRepositories.findByScopeId(target.id),
      this.scopeRepositories.findByScopeId(source.id),
    ]);
    const sourcePath = resolveScopeWorkspaceFilePath(source, sourceRepositories, input.normalizedPath);
    const targetPath = resolveScopeWorkspaceFilePath(target, targetRepositories, input.normalizedPath);
    const content = await readFile(sourcePath, 'utf8');
    await writeFile(targetPath, content, 'utf8');
    return this.markFilesystemChanged(target.id, [input.normalizedPath]);
  }

  /** Keeps a reusable scope aligned with the workspace the resolver just opened. */
  private async syncScopeWithWorkspace(
    scope: ChangeScopeEntity,
    input: {
      projectId: string;
      repositoryPath: string;
      destinationBranch: string;
      baseSha: string;
      headSha?: string | null;
      workspacePath: string;
      legacyLineageId?: string | null;
      generationRunId?: string | null;
      workspaceDriver?: string;
    },
  ): Promise<ChangeScopeEntity> {
    const baseShaChanged = scope.baseSha !== input.baseSha;
    const workspacePathChanged = scope.workspacePath !== input.workspacePath;
    const updated = await this.scopes.update(scope.id, {
      projectId: input.projectId,
      repositoryPath: input.repositoryPath,
      destinationBranch: input.destinationBranch,
      baseSha: input.baseSha,
      headSha: input.headSha ?? scope.headSha,
      workspacePath: input.workspacePath,
      legacyLineageId: input.legacyLineageId ?? scope.legacyLineageId,
      workspaceDriver: input.workspaceDriver ?? scope.workspaceDriver,
      generationRunId: input.generationRunId ?? scope.generationRunId,
      status: ChangeScopeStatus.ACTIVE,
      freshness: ChangeScopeFreshness.RECONCILING,
      lastMeaningfulActivityAt: new Date(),
      ...(baseShaChanged || workspacePathChanged ? { changeVersion: scope.changeVersion + 1 } : {}),
    });
    if (!updated) throw new Error(`Change scope ${scope.id} disappeared while syncing workspace metadata.`);
    return updated;
  }

  private buildRepositoryWorkspacePatch(
    existing: ChangeScopeRepositoryEntity,
    input: Pick<ChangeScopeRepositoryEntity, 'repositoryId' | 'repositoryRelativePath' | 'repositoryPath' | 'workspacePath' | 'destinationBranch' | 'baseSha'> &
      Partial<
        Pick<ChangeScopeRepositoryEntity, 'workspaceBundleId' | 'lineageId' | 'workspaceSessionId' | 'headSha' | 'status' | 'freshness' | 'statusReason'>
      >,
  ): Partial<ChangeScopeRepositoryEntity> {
    return {
      repositoryPath: input.repositoryPath,
      workspacePath: input.workspacePath,
      destinationBranch: input.destinationBranch,
      baseSha: input.baseSha,
      headSha: input.headSha ?? input.baseSha,
      workspaceBundleId: input.workspaceBundleId ?? existing.workspaceBundleId,
      lineageId: input.lineageId ?? existing.lineageId,
      workspaceSessionId: input.workspaceSessionId ?? existing.workspaceSessionId,
      status: input.status ?? ChangeScopeStatus.ACTIVE,
      freshness: input.freshness ?? ChangeScopeFreshness.RECONCILING,
      statusReason: input.statusReason ?? null,
    };
  }

  private async abandonSupersededOwnerScopes(integrated: ChangeScopeEntity): Promise<void> {
    const siblings = await this.scopes.findSiblingOwnerScopes(integrated.projectId, integrated.id, {
      conversationId: integrated.conversationId,
      taskId: integrated.taskId,
    });
    for (const sibling of siblings) {
      if (sibling.status === ChangeScopeStatus.ABANDONED || sibling.status === ChangeScopeStatus.INTEGRATED) continue;
      await this.scopes.update(sibling.id, {
        status: ChangeScopeStatus.ABANDONED,
        workspacePath: null,
        statusReason: `Superseded by integrated scope ${integrated.id}`,
      });
    }
  }

  private async createScope(
    input: Partial<ChangeScopeEntity> & Pick<ChangeScopeEntity, 'projectId' | 'ownerKind' | 'repositoryPath' | 'destinationBranch' | 'baseSha'>,
  ) {
    await this.tigReadiness.assertReady();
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
