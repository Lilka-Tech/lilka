import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskRevisionEntity } from '../entities/task-revision.entity';
import { WorkspaceRootStatus, WorkspaceSyncStatus } from '../enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '../repositories/task-revision.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceReconciliationRequestRepository } from '../repositories/workspace-reconciliation-request.repository';
import { WorkspaceRootRepository } from '../repositories/workspace-root.repository';
import { WorkspaceSessionRepository } from '../repositories/workspace-session.repository';
import { WorkspaceGitService } from './workspace-git.service';
import { WorkspaceLineageService } from './workspace-lineage.service';
import { WorkspaceRootService } from './workspace-root.service';
import { WorkspaceRootEventService } from './workspace-root-event.service';

@Injectable()
export class WorkspaceRootIntegrationCoordinatorService {
  constructor(
    private readonly roots: WorkspaceRootRepository,
    private readonly rootService: WorkspaceRootService,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly sessions: WorkspaceSessionRepository,
    private readonly revisions: TaskRevisionRepository,
    private readonly workspaceLineages: WorkspaceLineageService,
    private readonly git: WorkspaceGitService,
    @InjectPinoLogger(WorkspaceRootIntegrationCoordinatorService.name) private readonly logger: PinoLogger,
    @Optional() private readonly reconciliationRequests?: WorkspaceReconciliationRequestRepository,
    @Optional() private readonly events?: WorkspaceRootEventService,
  ) {}

  async integrateRevision(revisionId: string): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    const revision = await this.revisions.findById(revisionId);
    if (!revision) throw new Error(`Task revision ${revisionId} not found.`);
    const lineage = await this.lineages.findById(revision.lineageId);
    if (!lineage) throw new Error(`Workspace lineage ${revision.lineageId} not found.`);
    if (!lineage.workspaceRootId) {
      const root = await this.rootService.ensurePhysicalRoot({
        projectId: lineage.projectId,
        repositoryId: lineage.repositoryId ?? undefined,
        repositoryPath: lineage.repositoryPath,
        branch: lineage.destinationBranch,
      });
      lineage.workspaceRootId = root.id;
      revision.workspaceRootId = root.id;
      await this.lineages.update(lineage.id, { workspaceRootId: root.id });
    }
    const rootId = lineage.workspaceRootId;
    if (!rootId) throw new Error(`Workspace lineage ${lineage.id} has no workspace root after reconciliation.`);
    return this.rootService.serialize(rootId, async () => {
      await this.roots.update(rootId, { status: WorkspaceRootStatus.SYNCING, syncError: null });
      await this.publish(rootId, 'integration.started', `integration:${revision.id}:started`, { revisionId: revision.id });
      const result = await this.workspaceLineages.promoteRevisionLive(revision.id);
      if (!result.promoted) {
        // The integrated root remains valid. The later revision/session owns the
        // conflict and must be reconciled without degrading every sibling.
        await this.roots.update(rootId, { status: WorkspaceRootStatus.ACTIVE, syncError: result.error ?? 'A revision requires reconciliation.' });
        await this.publish(rootId, 'integration.conflicted', `integration:${revision.id}:conflicted`, { revisionId: revision.id, error: result.error ?? null });
        return result;
      }
      const rootHead = await this.git.resolveCommit(lineage.repositoryPath, lineage.destinationBranch);
      await this.roots.update(rootId, { headSha: rootHead, status: WorkspaceRootStatus.ACTIVE, syncError: null });
      await this.synchronizeSiblings(rootId, lineage.id, rootHead);
      await this.publish(rootId, 'integration.completed', `integration:${revision.id}:completed:${rootHead}`, { revisionId: revision.id, headSha: rootHead });
      return result;
    });
  }

  async listReconciliations(projectId: string) {
    if (!this.reconciliationRequests) return [];
    const roots = await this.rootService.list(projectId);
    const lineages = (await Promise.all(roots.map((root) => this.lineages.findByRootId(root.id)))).flat();
    return this.reconciliationRequests.findByLineageIds(lineages.map((lineage) => lineage.id));
  }

  async integrateLatestLineage(lineageId: string): Promise<{ promoted: boolean; revision: TaskRevisionEntity; error?: string }> {
    const revision = await this.revisions.findLatestPromotable(lineageId);
    if (!revision) throw new Error(`Workspace lineage ${lineageId} has no completed revision to integrate.`);
    return this.integrateRevision(revision.id);
  }

  async synchronizePending(lineageId: string): Promise<void> {
    const lineage = await this.lineages.findById(lineageId);
    if (!lineage?.workspaceRootId || !lineage.activeSessionId) return;
    const root = await this.rootService.require(lineage.workspaceRootId);
    await this.synchronizeLineage(lineage.id, lineage.activeSessionId, root.headSha);
  }

  async retryConflict(lineageId: string): Promise<void> {
    const lineage = await this.lineages.findById(lineageId);
    if (!lineage?.workspaceRootId || !lineage.activeSessionId) throw new Error(`Workspace lineage ${lineageId} has no active rooted session.`);
    const session = await this.sessions.findById(lineage.activeSessionId);
    if (session?.syncStatus !== WorkspaceSyncStatus.FAILED) throw new Error('Manual retry is available only after automatic reconciliation has failed twice.');
    await this.sessions.update(session.id, { reconciliationAttempts: 0, syncStatus: WorkspaceSyncStatus.SYNC_PENDING });
    const root = await this.rootService.require(lineage.workspaceRootId);
    await this.synchronizeLineage(lineage.id, session.id, root.headSha);
  }

  async reportReconciliation(lineageId: string, requestId: string, status: 'completed' | 'failed', payload: Record<string, unknown> = {}) {
    const lineage = await this.lineages.findById(lineageId);
    if (!lineage?.workspaceRootId) return;
    await this.publish(lineage.workspaceRootId, `reconciliation.${status}`, `reconciliation:${requestId}:${status}`, { lineageId, requestId, ...payload });
  }

  async synchronizeRoot(rootId: string, rootHead?: string): Promise<void> {
    const root = await this.rootService.require(rootId);
    await this.synchronizeSiblings(rootId, '', rootHead ?? root.headSha);
  }

  private async synchronizeSiblings(rootId: string, sourceLineageId: string, rootHead: string): Promise<void> {
    const siblings = await this.lineages.findByRootId(rootId);
    for (const sibling of siblings) {
      if (!sibling.activeSessionId) continue;
      if (sibling.activeTaskId) {
        await this.sessions.update(sibling.activeSessionId, {
          pendingRootSha: rootHead,
          syncStatus: WorkspaceSyncStatus.BLOCKED_ACTIVE,
        });
        await this.publish(rootId, 'sync.pending', `sync:${sibling.activeSessionId}:${rootHead}:pending`, { lineageId: sibling.id, rootHead });
        continue;
      }
      try {
        await this.synchronizeLineage(sibling.id, sibling.activeSessionId, rootHead);
      } catch (error) {
        await this.roots.update(rootId, { status: WorkspaceRootStatus.ACTIVE, syncError: 'A worktree requires reconciliation.' });
        this.logger.warn(`rootId="${rootId}" siblingLineageId="${sibling.id}" sync failed: ${error instanceof Error ? error.message : String(error)}`);
        if (sibling.id === sourceLineageId) continue;
      }
    }
  }

  private async synchronizeLineage(lineageId: string, sessionId: string, rootHead: string): Promise<void> {
    const lineage = await this.lineages.findById(lineageId);
    const session = await this.sessions.findById(sessionId);
    if (!lineage?.activeWorktreePath || !session) return;
    if (session.syncStatus === WorkspaceSyncStatus.FAILED && session.reconciliationAttempts >= 2) {
      throw new Error(`Workspace session ${session.id} is blocked after two failed reconciliation attempts.`);
    }
    if (session.syncedRootSha === rootHead && session.syncStatus === WorkspaceSyncStatus.SYNCED) return;
    if (lineage.activeTaskId) {
      await this.sessions.update(session.id, { pendingRootSha: rootHead, syncStatus: WorkspaceSyncStatus.BLOCKED_ACTIVE });
      return;
    }
    await this.sessions.update(session.id, { pendingRootSha: rootHead, syncStatus: WorkspaceSyncStatus.SYNCING });
    try {
      const head = await this.git.rebaseWorkspaceOnto(lineage.activeWorktreePath, rootHead);
      await this.lineages.update(lineage.id, { continuationHeadSha: head, baseSha: rootHead });
      await this.sessions.update(session.id, {
        syncedRootSha: rootHead,
        pendingRootSha: null,
        syncStatus: WorkspaceSyncStatus.SYNCED,
        conflictData: null,
        reconciliationAttempts: 0,
      });
      if (lineage.workspaceRootId)
        await this.publish(lineage.workspaceRootId, 'sync.completed', `sync:${session.id}:${rootHead}:completed`, {
          lineageId,
          sessionId: session.id,
          rootHead,
        });
      if (lineage.workspaceRootId) {
        const activeSessions = await this.sessions.findActiveByRootId(lineage.workspaceRootId);
        if (activeSessions.every((active) => active.syncStatus === WorkspaceSyncStatus.SYNCED)) {
          await this.roots.update(lineage.workspaceRootId, { status: WorkspaceRootStatus.ACTIVE, syncError: null });
        }
      }
    } catch (error) {
      await this.git.abortWorkspaceRebase(lineage.activeWorktreePath);
      const message = error instanceof Error ? error.message : String(error);
      const attempts = session.reconciliationAttempts + 1;
      await this.sessions.update(session.id, {
        pendingRootSha: rootHead,
        syncStatus: attempts >= 2 ? WorkspaceSyncStatus.FAILED : WorkspaceSyncStatus.CONFLICTED,
        conflictData: { message, lineageId, rootHead },
        reconciliationAttempts: attempts,
      });
      if (lineage.workspaceRootId)
        await this.publish(lineage.workspaceRootId, 'sync.conflicted', `sync:${session.id}:${rootHead}:conflicted:${attempts}`, {
          lineageId,
          sessionId: session.id,
          rootHead,
          attempt: attempts,
          error: message,
        });
      if (attempts <= 2 && this.reconciliationRequests && !(await this.reconciliationRequests.findOpenForSession(session.id))) {
        const revisions = await this.revisions.findByLineageId(lineageId);
        const original = revisions.at(-1);
        if (original) {
          await this.reconciliationRequests.create({
            lineageId,
            sessionId: session.id,
            ownerTaskId: original.taskId,
            rootHeadSha: rootHead,
            originalRevisionId: original.id,
            originalPatch: original.patch ?? null,
            conflictData: { message, lineageId, rootHead, changedFiles: original.changedFiles ?? [] },
            attempt: attempts,
            status: 'pending',
          });
          if (lineage.workspaceRootId)
            await this.publish(lineage.workspaceRootId, 'reconciliation.started', `reconciliation:${session.id}:${attempts}`, {
              lineageId,
              sessionId: session.id,
              attempt: attempts,
            });
        }
      }
      throw error;
    }
  }

  private async publish(rootId: string, type: string, idempotencyKey: string, payload: Record<string, unknown>) {
    if (!this.events) return;
    const root = await this.roots.findById(rootId);
    if (!root?.projectId) return;
    await this.events.publish({ projectId: root.projectId, rootId, type, idempotencyKey, payload });
  }
}
