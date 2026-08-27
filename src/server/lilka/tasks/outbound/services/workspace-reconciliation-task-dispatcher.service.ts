import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  TaskRevisionExecutionStatus,
  TaskRevisionKind,
  WorkspaceStrategy,
  WorkspaceSyncStatus,
} from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '@/server/lilka/workspace-lineages/domain/repositories/task-revision.repository';
import { WorkspaceLineageRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-lineage.repository';
import { WorkspaceReconciliationRequestRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-reconciliation-request.repository';
import { WorkspaceSessionRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-session.repository';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceRootPromotionService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-promotion.service';
import { WorkspaceRootMigrationSeed } from '@/server/lilka/workspace-lineages/outbound/seed/workspace-root-migration.seed';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TaskRepository } from '../../domain/repositories/task.repository';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '../../domain/use-cases/execute-task.use-case';

@Injectable()
export class WorkspaceReconciliationTaskDispatcher implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  constructor(
    private readonly requests: WorkspaceReconciliationRequestRepository,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly sessions: WorkspaceSessionRepository,
    private readonly git: WorkspaceGitService,
    private readonly promotions: WorkspaceRootPromotionService,
    private readonly tasks: TaskRepository,
    private readonly createTask: CreateTaskUseCase,
    private readonly executeTask: ExecuteTaskUseCase,
    private readonly migration: WorkspaceRootMigrationSeed,
    private readonly revisions: TaskRevisionRepository,
    private readonly integration: WorkspaceRootIntegrationCoordinatorService,
    @InjectPinoLogger(WorkspaceReconciliationTaskDispatcher.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migration.ensureMigrated();
    await this.drain();
    this.timer = setInterval(() => void this.drain(), 2_000);
    this.timer.unref?.();
  }
  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const request of await this.requests.findPending()) {
        await this.dispatch(request.id).catch(async (error) => {
          const message = this.message(error);
          await this.requests.update(request.id, { status: 'failed', completedAt: new Date(), error: message });
          await this.integration?.reportReconciliation(request.lineageId, request.id, 'failed', { attempt: request.attempt, error: message });
          if (request.attempt < 2) {
            await this.requests.create({
              lineageId: request.lineageId,
              sessionId: request.sessionId,
              ownerTaskId: request.ownerTaskId,
              rootHeadSha: request.rootHeadSha,
              promotionId: request.promotionId ?? null,
              technicalWorktreePath: request.technicalWorktreePath ?? null,
              originalRevisionId: request.originalRevisionId ?? null,
              originalPatch: request.originalPatch ?? null,
              conflictData: { ...(request.conflictData ?? {}), previousAttemptError: message },
              status: 'pending',
              attempt: request.attempt + 1,
              reconciliationTaskId: null,
              error: null,
              completedAt: null,
            });
          } else {
            await this.sessions.update(request.sessionId, { syncStatus: WorkspaceSyncStatus.FAILED, reconciliationAttempts: 2 });
          }
          this.logger.warn(`workspace reconciliation dispatch failed requestId="${request.id}": ${message}`);
        });
      }
    } finally {
      this.running = false;
    }
  }

  private async dispatch(requestId: string): Promise<void> {
    const request = await this.requests.findById(requestId);
    if (!request || request.status !== 'pending') return;
    const lineage = await this.lineages.findById(request.lineageId);
    const owner = await this.tasks.findById(request.ownerTaskId);
    if (!lineage?.activeWorktreePath || !owner) throw new Error('Reconciliation owner or worktree no longer exists.');
    const agentId = owner.agentId ?? owner.agentVersions?.findLast((version) => Boolean(version.agentId))?.agentId ?? null;
    if (!agentId) throw new Error(`Task ${owner.id} has no agent that can reconcile its workspace.`);
    await this.requests.update(request.id, { status: 'running', error: null });
    const targetPath = request.technicalWorktreePath ?? lineage.activeWorktreePath;
    if (!request.promotionId) await this.git.prepareWorkspaceRegeneration(targetPath, request.rootHeadSha);
    const task = await this.createTask.execute({
      type: TaskType.RAW,
      projectId: owner.projectId ?? undefined,
      agentId,
      input: this.prompt(request),
      context: { currentPath: targetPath },
      useWorktree: !request.promotionId,
      workspaceStrategy: request.promotionId ? undefined : WorkspaceStrategy.INHERIT,
      workspaceLineageId: request.promotionId ? null : lineage.id,
      workspaceReconciliationRequestId: request.id,
      spawnedByTaskId: owner.id,
      autoStart: false,
    });
    if (!task) throw new Error('Could not create reconciliation task.');
    await this.requests.update(request.id, { reconciliationTaskId: task.id });
    await this.executeTask.execute(task.id);
    const completed = await this.tasks.findById(task.id);
    if (completed?.status === TaskStatus.COMPLETED && request.promotionId) {
      const promotion = await this.promotions.completeResolution(request.promotionId, completed.output ?? 'Automatic reconciliation completed.');
      const sourceRoot = await this.promotions.sourceRoot(request.promotionId);
      if (promotion.resultHeadSha && sourceRoot) {
        const changedFiles = await this.git.changedFiles(sourceRoot.repositoryPath, request.rootHeadSha, promotion.resultHeadSha);
        const patch = await this.git.diffBetween(sourceRoot.repositoryPath, request.rootHeadSha, promotion.resultHeadSha);
        await this.revisions.create({
          taskId: task.id,
          attempt: request.attempt,
          executionAttemptId: `root-promotion-reconciliation:${request.id}`,
          lineageId: lineage.id,
          workspaceRootId: sourceRoot.id,
          workspaceSessionId: request.sessionId,
          parentRevisionId: request.originalRevisionId ?? null,
          observedStartSha: request.rootHeadSha,
          baseSha: request.rootHeadSha,
          headSha: promotion.resultHeadSha,
          branch: sourceRoot.branch,
          worktreePath: request.technicalWorktreePath ?? null,
          changedFiles,
          patch,
          integrationCommitSha: promotion.mergeCommitSha ?? promotion.resultHeadSha,
          kind: TaskRevisionKind.ROOT_PROMOTION_CONFLICT_RESOLUTION,
          validationSummary: completed.output ?? 'Automatic root promotion reconciliation completed.',
          executionStatus: TaskRevisionExecutionStatus.COMPLETED,
          promotedAt: new Date(),
        });
      }
      await this.requests.update(request.id, { status: 'completed', completedAt: new Date(), error: null });
      await this.integration?.reportReconciliation(request.lineageId, request.id, 'completed', { attempt: request.attempt, promotionId: request.promotionId });
      return;
    }
    const session = await this.sessions.findById(request.sessionId);
    if (completed?.status === TaskStatus.COMPLETED && session?.syncStatus === WorkspaceSyncStatus.SYNCED) {
      await this.requests.update(request.id, { status: 'completed', completedAt: new Date(), error: null });
      await this.integration?.reportReconciliation(request.lineageId, request.id, 'completed', { attempt: request.attempt });
      return;
    }
    const error =
      session && session.syncStatus !== WorkspaceSyncStatus.SYNCED
        ? `Reconciliation left the workspace as ${session.syncStatus}.`
        : completed?.output || `Reconciliation task ended as ${completed?.status ?? 'missing'}.`;
    await this.requests.update(request.id, { status: 'failed', completedAt: new Date(), error });
    await this.integration?.reportReconciliation(request.lineageId, request.id, 'failed', { attempt: request.attempt, error });
    if (request.attempt < 2) {
      await this.requests.create({
        lineageId: request.lineageId,
        sessionId: request.sessionId,
        ownerTaskId: task.id,
        rootHeadSha: request.rootHeadSha,
        originalRevisionId: request.originalRevisionId ?? null,
        originalPatch: request.originalPatch ?? null,
        conflictData: { ...(request.conflictData ?? {}), previousAttemptError: error },
        attempt: request.attempt + 1,
        status: 'pending',
      });
    } else {
      await this.sessions.update(request.sessionId, { syncStatus: WorkspaceSyncStatus.FAILED, reconciliationAttempts: 2 });
    }
  }

  private prompt(request: { attempt: number; rootHeadSha: string; originalPatch?: string | null; conflictData?: Record<string, unknown> | null }): string {
    return (
      `Você está reconciliando automaticamente uma alteração que conflitou com o estado já integrado.\n\n` +
      `Esta é a tentativa ${request.attempt} de 2. A worktree já foi reposicionada sobre ${request.rootHeadSha}. ` +
      `Recrie a intenção original sobre o estado atual, resolva semanticamente os conflitos e execute os testes relevantes. ` +
      `Não use comandos Git mutáveis; o Lilka persistirá e integrará a revisão.\n\n` +
      `Evidência do conflito:\n${JSON.stringify(request.conflictData ?? {}, null, 2)}\n\nPatch original:\n${request.originalPatch ?? '(indisponível)'}`
    );
  }
  private message(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
