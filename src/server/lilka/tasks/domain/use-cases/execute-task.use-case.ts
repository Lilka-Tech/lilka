import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ChangeScopeLiveTrackingService } from '@/server/lilka/change-scopes/domain/services/change-scope-live-tracking.service';
import { ChangeSnapshotService } from '@/server/lilka/change-scopes/domain/services/change-snapshot.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import type { TaskRevisionEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision.entity';
import { isCompositeWorkspaceBundle } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { TaskRevisionExecutionStatus, TaskRevisionKind, TaskRevisionSetStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { TaskRevisionRepository } from '@/server/lilka/workspace-lineages/domain/repositories/task-revision.repository';
import { TaskRevisionSetRepository } from '@/server/lilka/workspace-lineages/domain/repositories/task-revision-set.repository';
import { WorkspaceBundleRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-bundle.repository';
import { WorkspaceLineageRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-lineage.repository';
import {
  CompositeWorkspaceFilesService,
  type CompositeWorkspaceFilesState,
} from '@/server/lilka/workspace-lineages/domain/services/composite-workspace-files.service';
import { WorkspaceBundlePromotionService } from '@/server/lilka/workspace-lineages/domain/services/workspace-bundle-promotion.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';
import { WorkspaceSessionGitQueueService } from '@/server/lilka/workspace-lineages/domain/services/workspace-session-git-queue.service';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyContract } from '../contracts/agency.contract';
import { AgencyVersionQueryContract } from '../contracts/agency-version-query.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import { TaskEntity } from '../entities/task.entity';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import { TaskRepository } from '../repositories/task.repository';
import { GitWorktreeService } from '../services/git-worktree.service';
import { QualityGateEvaluator } from '../services/quality-gate-evaluator.service';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskDependencyService } from '../services/task-dependency.service';
import { resolveExecutionCheckpoint } from '../services/task-execution-checkpoint.service';
import { TASK_EXECUTION_HEARTBEAT_INTERVAL_MS } from '../services/task-execution-lease.constants';
import { buildTaskFinalReportFallback, TaskFinalReportService } from '../services/task-final-report.service';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskStepTraversalService } from '../services/task-step-traversal.service';
import { TaskTerminalService } from '../services/task-terminal.service';
import { accumulateStepUsage } from '../services/task-usage.helper';
import type { AgentVersionSnapshot, TaskTerminalOutcome, TaskUpdatePayload } from '../types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';

type WorktreeExecutionInfo = {
  path: string;
  branch: string;
  repoPath: string;
  baseBranch: string;
  lineageId?: string;
  sessionId?: string;
  baseSha?: string;
  scopeId?: string;
  bundleId?: string;
  members?: Array<{
    repositoryId: string;
    repositoryRelativePath: string;
    repoPath: string;
    path: string;
    branch: string;
    baseBranch: string;
    baseSha: string;
    lineageId: string;
    sessionId?: string;
  }>;
  workspaceFiles?: CompositeWorkspaceFilesState;
};

@Injectable()
export class ExecuteTaskUseCase {
  constructor(
    @InjectPinoLogger(ExecuteTaskUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly messageService: MessageContract,
    private readonly agencyService: AgencyContract,
    private readonly taskLifecycleNotifier: TaskLifecycleNotifierContract,
    private readonly abortRegistry: TaskAbortRegistryService,
    private readonly liveEvents: TaskLiveEventService,
    private readonly agencyVersionQuery: AgencyVersionQueryContract,
    private readonly qualityGateEvaluator: QualityGateEvaluator,
    private readonly stepPrep: StepPreparationService,
    private readonly taskStepTraversal: TaskStepTraversalService,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    @Optional() private readonly taskDependencyService?: TaskDependencyService,
    @Optional() private readonly gitWorktreeService?: GitWorktreeService,
    @Optional() private readonly taskFinalReportService?: TaskFinalReportService,
    @Optional() private readonly agentCapabilityResolver?: AgentCapabilityResolverService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly workspaceLineages?: WorkspaceLineageService,
    @Optional() private readonly taskTerminal?: TaskTerminalService,
    @Optional() private readonly workspaceGitQueue?: WorkspaceSessionGitQueueService,
    @Optional() private readonly changeScopes?: ChangeScopeService,
    @Optional() private readonly changeSnapshots?: ChangeSnapshotService,
    @Optional() private readonly changeScopeTracking?: ChangeScopeLiveTrackingService,
    @Optional() private readonly workspaceBundles?: WorkspaceBundleRepository,
    @Optional() private readonly workspaceLineageRepository?: WorkspaceLineageRepository,
    @Optional() private readonly taskRevisionSets?: TaskRevisionSetRepository,
    @Optional() private readonly taskRevisionRepository?: TaskRevisionRepository,
    @Optional() private readonly workspaceBundlePromotions?: WorkspaceBundlePromotionService,
    @Optional() private readonly compositeWorkspaceFiles?: CompositeWorkspaceFilesService,
    @Optional() private readonly workspaceRootIntegration?: WorkspaceRootIntegrationCoordinatorService,
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.debug(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== TaskStatus.PENDING) {
      this.logger.debug(`completed`);
      return;
    }
    if (!(await this.isDependencyReady(task))) {
      this.logger.info(`taskId="${task.id}" remains pending because dependency "${task.dependsOnTaskId}" is not completed`);
      return;
    }

    const runnerId = randomUUID();
    const claimed = await this.claimExecutionLease(task.id, runnerId);
    if (!claimed) {
      this.logger.info(`taskId="${task.id}" already claimed by another executor`);
      return;
    }
    await this.traceSafely(task.id, () => this.executionTraces?.startTask(task.id, runnerId));

    this.liveEvents.registerTaskAgency(task.id, task.agencyId);
    const abortController = this.abortRegistry.register(task.id, TaskAbortRegistryService.DEFAULT_STEP_TIMEOUT_MS);
    task.status = TaskStatus.RUNNING;
    task.executionRunnerId = runnerId;
    task.executionHeartbeatAt = new Date();
    await this.notifyUpdated(task);
    this.liveEvents.publishTask(task);
    const stopLeaseHeartbeat = this.startLeaseHeartbeat(task.id, runnerId, abortController);
    const startedAt = Date.now();
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null as number | null };
    let worktreeInfo: WorktreeExecutionInfo | null = null;
    let executionResult: { text: string; terminalStatus?: TaskStatus; terminalOutcome?: TaskTerminalOutcome } | null = null;
    let terminalStatus: TaskStatus = TaskStatus.COMPLETED;
    let outputSuffix = '';
    let caughtError: unknown = null;
    let rootLeaseOpened = false;

    try {
      worktreeInfo = await this.prepareWorktree(task);
      if (worktreeInfo?.scopeId && task.agentId) {
        await this.changeScopes?.openLease({
          scopeId: worktreeInfo.scopeId,
          executionId: task.id,
          agentId: task.agentId ?? `agency:${task.agencyId ?? 'unknown'}`,
          attemptId: runnerId,
        });
        rootLeaseOpened = true;
      }
      if (worktreeInfo?.scopeId) {
        this.changeScopeTracking?.start(worktreeInfo.scopeId, worktreeInfo.path, runnerId);
      }
      executionResult = await this.runExecution(task, usage, abortController.signal, worktreeInfo, runnerId);
      terminalStatus = executionResult.terminalStatus ?? TaskStatus.COMPLETED;
    } catch (err) {
      caughtError = err;
      if (isTaskCancelledError(err)) {
        terminalStatus = TaskStatus.CANCELLED;
      } else {
        terminalStatus = TaskStatus.FAILED;
      }
    } finally {
      if (worktreeInfo) {
        try {
          await this.assertExecutionLease(task.id, runnerId);
          const finalized = await this.finalizeWorktreeExecution(task, worktreeInfo, {
            executionAttemptId: runnerId,
            executionOutput: executionResult?.text ?? '',
            terminalStatus,
            usage,
          });
          outputSuffix = finalized.outputSuffix;
          if (executionResult?.terminalOutcome && finalized.taskRevisionId) {
            executionResult.terminalOutcome.revisionId = finalized.taskRevisionId;
          }
          if (worktreeInfo.scopeId && this.changeScopes && this.changeSnapshots) {
            await this.changeScopes.markFilesystemChanged(worktreeInfo.scopeId, []);
            await this.changeSnapshots.capture(worktreeInfo.scopeId, {
              executionId: task.id,
              attemptId: runnerId,
              validationSummary: finalized.agentFinalReport,
            });
          }
        } catch (finalizeErr) {
          this.logger.error(`Task ${task.id} worktree finalization failed: ${finalizeErr}`);
          const finalizeMessage = finalizeErr instanceof Error ? finalizeErr.message : String(finalizeErr);
          outputSuffix += `\n\n[Lilka] Falha na finalização do worktree: ${finalizeMessage}`;
          if (!caughtError) {
            terminalStatus = TaskStatus.FAILED;
          }
        }
      }
      if (worktreeInfo?.scopeId) {
        await this.changeScopeTracking?.stop(worktreeInfo.scopeId, runnerId, false).catch(() => undefined);
        if (rootLeaseOpened) await this.changeScopes?.closeLease(worktreeInfo.scopeId, task.id, runnerId).catch(() => undefined);
      }
      if (worktreeInfo?.bundleId && worktreeInfo.members && this.workspaceLineageRepository) {
        await Promise.all(worktreeInfo.members.map((member) => this.workspaceLineageRepository?.releaseContinuation(member.lineageId, task.id))).catch(
          () => undefined,
        );
      }
      // A sibling may have advanced the root while this lease was active. The
      // worktree is synchronized only after every ownership lease is released.
      if (this.workspaceRootIntegration && worktreeInfo) {
        const lineageIds = worktreeInfo.members?.map((member) => member.lineageId) ?? (worktreeInfo.lineageId ? [worktreeInfo.lineageId] : []);
        for (const lineageId of lineageIds) {
          await this.workspaceRootIntegration
            .synchronizePending(lineageId)
            .catch((error) =>
              this.logger.warn(`Deferred workspace sync failed lineageId="${lineageId}": ${error instanceof Error ? error.message : String(error)}`),
            );
        }
      }
      this.abortRegistry.unregister(task.id);
      stopLeaseHeartbeat();
    }

    if (caughtError) {
      const failureMessage = caughtError instanceof Error ? caughtError.message : String(caughtError);
      if (isTaskCancelledError(caughtError)) {
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          await this.notifyUpdated(refreshed);
          this.liveEvents.publishTask(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
      } else {
        const errorMessage = caughtError instanceof Error ? caughtError.stack || caughtError.message : String(caughtError);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          await this.updateStatus(task, TaskStatus.FAILED, `${failureMessage}${outputSuffix}`, {
            executionAttemptId: runnerId,
            reason: failureMessage,
            failureMessage,
            failureCode: caughtError instanceof Error ? caughtError.name : 'TASK_EXECUTION_ERROR',
          });
          void this.taskLifecycleNotifier.notifyFailed(task.id, task.agencyId ?? null);
        } catch (updateErr) {
          this.logger.error(`Failed to update task ${task.id} status to failed: ${updateErr}`);
        }
      }
      await this.closeTaskExecution(task.id, terminalStatus, runnerId, caughtError);
      await this.releaseExecutionLease(task.id, runnerId);
      this.logger.debug(`completed`);
      return;
    }

    try {
      await this.updateStatus(task, terminalStatus, (executionResult?.text ?? '') + outputSuffix, {
        executionAttemptId: runnerId,
        ...executionResult?.terminalOutcome,
      });
      await this.repo.updateExecutionMetrics(task.id, {
        tokensIn: usage.tokensIn || null,
        tokensOut: usage.tokensOut || null,
        costUsd: usage.costUsd,
        durationMs: Date.now() - startedAt,
      });

      if (terminalStatus === TaskStatus.FAILED) {
        void this.taskLifecycleNotifier.notifyFailed(task.id, task.agencyId ?? null);
      } else if (terminalStatus === TaskStatus.CANCELLED) {
        // cancelled tasks already publish lifecycle via updateStatus
      } else {
        void this.taskLifecycleNotifier.notifyCompleted(task.id, task.agencyId ?? null);
      }
    } catch (err) {
      if (isTaskCancelledError(err)) {
        terminalStatus = TaskStatus.CANCELLED;
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          await this.notifyUpdated(refreshed);
          this.liveEvents.publishTask(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
      } else {
        terminalStatus = TaskStatus.FAILED;
        const errorMessage = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          const failureMessage = err instanceof Error ? err.message : String(err);
          await this.updateStatus(task, TaskStatus.FAILED, failureMessage, {
            executionAttemptId: runnerId,
            reason: failureMessage,
            failureMessage,
            failureCode: err instanceof Error ? err.name : 'TASK_FINALIZATION_ERROR',
          });
          void this.taskLifecycleNotifier.notifyFailed(task.id, task.agencyId ?? null);
        } catch (updateErr) {
          this.logger.error(`Failed to update task ${task.id} status to failed: ${updateErr}`);
        }
      }
    } finally {
      await this.closeTaskExecution(task.id, terminalStatus, runnerId);
      await this.releaseExecutionLease(task.id, runnerId);
    }
    this.logger.debug(`completed`);
  }

  private async closeTaskExecution(taskId: string, status: TaskStatus, executionAttemptId: string, error?: unknown): Promise<void> {
    const trace = await this.executionTraces?.ensureTaskTrace(taskId).catch(() => null);
    if (!trace || trace.metadata?.executionAttemptId !== executionAttemptId) return;
    const traceStatus = status === TaskStatus.COMPLETED ? 'completed' : status === TaskStatus.CANCELLED ? 'cancelled' : 'failed';
    await this.traceSafely(taskId, () =>
      this.executionTraces?.closeExecution(trace.id, traceStatus, {
        taskId,
        executionAttemptId,
        ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}),
      }),
    );
  }

  private async claimExecutionLease(taskId: string, runnerId: string): Promise<boolean> {
    // The optional branch keeps legacy unit doubles focused on orchestration;
    // production always supplies the repository's atomic conditional update.
    const leaseRepository = this.repo as TaskRepository & {
      claimPendingExecutionLease?: (id: string, runner: string, now: Date) => Promise<boolean>;
    };
    return leaseRepository.claimPendingExecutionLease ? leaseRepository.claimPendingExecutionLease(taskId, runnerId, new Date()) : true;
  }

  private async isDependencyReady(task: TaskEntity): Promise<boolean> {
    if (!task.dependsOnTaskId) return true;
    const dependency = await this.repo.findById(task.dependsOnTaskId);
    return dependency?.status === TaskStatus.COMPLETED;
  }

  private startLeaseHeartbeat(taskId: string, runnerId: string, abortController: AbortController): () => void {
    const leaseRepository = this.repo as TaskRepository & {
      heartbeatExecutionLease?: (id: string, runner: string, now: Date) => Promise<boolean>;
    };
    if (!leaseRepository.heartbeatExecutionLease) return () => undefined;

    const heartbeat = async () => {
      try {
        const retained = await leaseRepository.heartbeatExecutionLease?.(taskId, runnerId, new Date());
        if (retained === false && !abortController.signal.aborted) {
          abortController.abort(new Error('Task execution lease was lost'));
        }
      } catch (error) {
        this.logger.warn(`taskId="${taskId}" failed to persist execution heartbeat: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    const timer = setInterval(() => void heartbeat(), TASK_EXECUTION_HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(timer);
  }

  private async releaseExecutionLease(taskId: string, runnerId: string): Promise<void> {
    const leaseRepository = this.repo as TaskRepository & {
      releaseExecutionLease?: (id: string, runner: string) => Promise<void>;
    };
    try {
      await leaseRepository.releaseExecutionLease?.(taskId, runnerId);
    } catch (error) {
      this.logger.warn(`taskId="${taskId}" failed to release execution lease: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async assertExecutionLease(taskId: string, runnerId: string): Promise<void> {
    const leaseRepository = this.repo as TaskRepository & {
      heartbeatExecutionLease?: (id: string, runner: string, now: Date) => Promise<boolean>;
    };
    if (!leaseRepository.heartbeatExecutionLease) return;
    const retained = await leaseRepository.heartbeatExecutionLease(taskId, runnerId, new Date());
    if (!retained) {
      // A terminal tool commits atomically before returning its result, which
      // clears the running lease. The same accepted attempt may still finish
      // worktree promotion; any other runner remains stale.
      const committed = await this.repo.findById(taskId);
      if (committed?.terminalOutcome?.executionAttemptId === runnerId) return;
      throw new Error(`TASK_EXECUTION_LEASE_LOST: stale attempt "${runnerId}" cannot finalize task "${taskId}".`);
    }
  }

  private async updateStatus(
    task: TaskEntity,
    status: TaskEntity['status'],
    output?: string | null,
    terminal?: Partial<TaskTerminalOutcome> & { executionAttemptId?: string | null },
  ): Promise<void> {
    this.logger.debug(`input=taskId="${task.id}", status="${status}"`);
    task.status = status;
    if (output !== undefined) {
      task.output = output;
    }
    if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
      if (this.taskTerminal) {
        await this.taskTerminal.finalize({
          taskId: task.id,
          status,
          summary: output,
          executionAttemptId: terminal?.executionAttemptId,
          validation: terminal?.validation,
          revisionId: terminal?.revisionId,
          failureCode: terminal?.failureCode,
          failureMessage: terminal?.failureMessage,
          evidence: terminal?.evidence,
          actorType: 'system',
          reason: terminal?.reason ?? (status === TaskStatus.FAILED ? (output ?? null) : null),
        });
      } else {
        await this.repo.updateExecutionState(task.id, status, output);
        if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
          this.liveEvents.publish(task.id, {
            source: 'task',
            kind: `task.${status}`,
            type: status === TaskStatus.FAILED ? 'error' : 'done',
            taskId: task.id,
            status,
            ...(terminal?.reason ? { error: terminal.reason } : {}),
          });
        }
      }
    } else {
      await this.repo.updateExecutionState(task.id, status, output);
    }

    const refreshed = await this.repo.findById(task.id);
    if (refreshed) {
      await this.notifyUpdated(refreshed);
    }
    this.logger.debug(`completed`);
  }

  private async runExecution(
    task: TaskEntity,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
    worktreeInfo?: WorktreeExecutionInfo | null,
    executionAttemptId?: string,
  ): Promise<{ text: string; terminalStatus?: TaskStatus; terminalOutcome?: TaskTerminalOutcome }> {
    // When running inside an isolated worktree, every downstream read of
    // `task.context`/`runtime.task.context` (both here and inside
    // TaskStepTraversalService) must see the worktree path instead of the
    // original repo path. Rather than threading an extra parameter through
    // every step-execution call, we swap in a shallow-cloned task whose
    // `context.currentPath` points at the worktree — everything else
    // (`id`, `stepExecutions`, `attachments`, ...) stays identical by
    // reference/value, so downstream code is unaffected.
    const executionTask: TaskEntity = worktreeInfo ? ({ ...task, context: this.buildExecutionContext(task, worktreeInfo) } as TaskEntity) : task;

    if (executionTask.type === TaskType.AGENT) {
      return { text: await this.runAgentExecution(executionTask, usage, abortSignal) };
    }
    if (!executionTask.agencyId) throw new Error(`Task ${executionTask.id} has no agencyId`);

    await this.agencyFinalStepService.ensureTerminalSteps(executionTask.agencyId as UUID);
    const agency = await this.agencyService.queryAgencyById(executionTask.agencyId);
    if (!agency) throw new Error(`Agency ${executionTask.agencyId} not found`);

    const completedStepIds = new Set(executionTask.completedStepIds ?? []);
    const stepExecutions = [...(executionTask.stepExecutions ?? [])];
    for (const record of stepExecutions) {
      if (record.status === 'completed') completedStepIds.add(record.stepId);
    }
    let writeQueue = Promise.resolve<TaskEntity | null>(null);
    const persist = (input: Omit<TaskUpdatePayload, 'id'>): Promise<TaskEntity | null> => {
      const payload = this.snapshotTaskUpdatePayload(executionTask.id, input);
      const next = writeQueue.catch(() => null).then(() => this.persistTaskUpdate(payload));
      writeQueue = next;
      return next;
    };

    const steps = this.stepPrep.prepareExecutableSteps(agency.steps ?? []);
    let allRootSteps = steps.filter((step) => !step.parentId).sort((left, right) => left.order - right.order);
    const finalStepId = this.agencyFinalStepService.resolveFinalStepId(allRootSteps);
    const failStepId = this.agencyFinalStepService.resolveFailStepId(allRootSteps);

    if (executionTask.startStepId) {
      const startIndex = allRootSteps.findIndex((s) => s.id === executionTask.startStepId);
      if (startIndex > 0) {
        allRootSteps = allRootSteps.slice(startIndex);
      }
    }

    this.logger.info(
      `Agency execution prepared: ${JSON.stringify({
        taskId: executionTask.id,
        agencyId: agency.id,
        rootStepCount: allRootSteps.length,
        rootSteps: allRootSteps.map((step) => ({ id: step.id, name: step.name, order: step.order, stepKind: step.stepKind ?? 'normal' })),
        startStepId: executionTask.startStepId ?? null,
        finalStepId,
        failStepId,
      })}`,
    );

    if (allRootSteps.filter((step) => !isTerminalStepKind(step.stepKind) && this.stepPrep.isExecutableStep(step)).length === 0) {
      throw new Error(`Agency "${agency.name}" has no executable steps. Assign agents, sub-agencies, or parallel branches before running tasks.`);
    }

    await this.persistVersionSnapshot(executionTask.id, agency.id, this.stepPrep.flattenSteps(allRootSteps));

    const checkpoint = resolveExecutionCheckpoint(allRootSteps, stepExecutions, executionTask.input ?? '', this.stepPrep);

    const runtime: ExecutionRuntime = {
      task: executionTask,
      usage,
      abortSignal,
      abortTask: () => this.abortRegistry.abort(executionTask.id),
      completedStepIds,
      stepExecutions,
      attemptsByStep: this.stepPrep.initializeAttemptCounters(stepExecutions),
      persist,
      agencyStack: [agency.id],
      messageService: this.messageService,
      onAgentStepStart:
        worktreeInfo?.scopeId && this.changeScopes
          ? async (step, attemptId) => {
              if (!step.agent?.id) return;
              await this.changeScopes?.openLease({
                scopeId: worktreeInfo.scopeId as string,
                executionId: `${executionTask.id}:${step.id}`,
                agentId: step.agent.id,
                stepId: step.id,
                attemptId,
              });
            }
          : undefined,
      onAgentStepEnd:
        worktreeInfo?.scopeId && this.changeScopes
          ? async (step, attemptId) => {
              await this.changeScopes?.closeLease(worktreeInfo.scopeId as string, `${executionTask.id}:${step.id}`, attemptId);
            }
          : undefined,
      commitTerminalOutcome:
        this.taskTerminal && executionAttemptId
          ? async (outcome) => {
              const committed = await this.taskTerminal?.finalize({
                taskId: executionTask.id,
                status: outcome.status === 'completed' ? TaskStatus.COMPLETED : outcome.status === 'cancelled' ? TaskStatus.CANCELLED : TaskStatus.FAILED,
                summary: outcome.summary,
                executionAttemptId,
                validation: outcome.validation,
                revisionId: outcome.revisionId,
                failureCode: outcome.failureCode,
                failureMessage: outcome.failureMessage,
                evidence: outcome.evidence,
                actorType: 'agent',
              });
              if (!committed) throw new Error('TASK_TERMINAL_COMMIT_UNAVAILABLE');
              return committed;
            }
          : undefined,
    };

    const { output, bypasses, routedToChildTasks, taskOutcome } = await this.taskStepTraversal.executeStepSequence(runtime, allRootSteps, checkpoint.input, {
      finalStepId,
      failStepId,
      initialStepIndex: checkpoint.stepIndex,
    });

    const completedExecutions = stepExecutions.filter((record) => record.status === 'completed');
    this.logger.info(
      `Agency execution finished: ${JSON.stringify({
        taskId: executionTask.id,
        stepExecutionCount: stepExecutions.length,
        completedStepCount: completedExecutions.length,
        routedToChildTasks,
      })}`,
    );

    if (stepExecutions.length === 0 && !routedToChildTasks) {
      throw new Error(`Task ${executionTask.id} completed without executing any agency steps.`);
    }

    if (!routedToChildTasks && completedExecutions.length > 0 && completedExecutions.every((record) => !record.output?.trim()) && !output.trim()) {
      throw new Error(`Task ${executionTask.id} completed without generating any step output.`);
    }

    const finalOutput = this.qualityGateEvaluator.appendBypassSummary(output, bypasses);
    if (bypasses.length > 0) {
      this.qualityGateEvaluator.updateLastCompletedStepOutput(stepExecutions, finalOutput);
      await persist({ stepExecutions });
    }

    if (taskOutcome) {
      return { text: finalOutput, terminalStatus: this.mapOutcomeLabelToStatus(taskOutcome.label), terminalOutcome: taskOutcome.terminalOutcome };
    }

    return { text: finalOutput };
  }

  private mapOutcomeLabelToStatus(label: AgencyOutcomeLabel): TaskStatus {
    if (label === 'falha') return TaskStatus.FAILED;
    if (label === 'cancelado') return TaskStatus.CANCELLED;
    return TaskStatus.COMPLETED;
  }

  private async runAgentExecution(
    task: TaskEntity,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!task.agentId) throw new Error(`Agent task ${task.id} has no agentId`);
    const startedAt = new Date().toISOString();
    const stepId = `agent:${task.agentId}`;
    const stepExecutions: NonNullable<TaskEntity['stepExecutions']> = [
      ...(task.stepExecutions ?? []),
      {
        stepId,
        stepName: 'Agent task',
        agentId: task.agentId,
        agentName: null,
        input: task.input ?? '',
        status: 'running',
        attempt: 1,
        startedAt,
      },
    ];
    await this.repo.update({ id: task.id, stepExecutions });

    try {
      const result = await this.messageService.generateStepMessage({
        taskId: task.id,
        projectId: task.projectId,
        stepId: null,
        agentId: task.agentId,
        stepName: 'Agent task',
        input: task.input ?? '',
        inputSource: 'user-input',
        context: task.context ?? undefined,
        attachments: task.attachments ?? undefined,
        abortSignal,
      });
      accumulateStepUsage(result.usage, usage);

      stepExecutions[stepExecutions.length - 1] = {
        ...stepExecutions[stepExecutions.length - 1],
        output: result.output,
        status: 'completed',
        completedAt: new Date().toISOString(),
      };
      await this.repo.update({ id: task.id, stepExecutions });
      return result.output;
    } catch (error) {
      stepExecutions[stepExecutions.length - 1] = {
        ...stepExecutions[stepExecutions.length - 1],
        output: error instanceof Error ? error.message : String(error),
        status: 'failed',
        completedAt: new Date().toISOString(),
      };
      await this.repo.update({ id: task.id, stepExecutions });
      throw error;
    }
  }

  private async prepareWorktree(task: TaskEntity): Promise<WorktreeExecutionInfo | null> {
    if (!task.useWorktree) return null;
    if (task.workspaceBundleId && this.workspaceBundles) {
      const bundle = await this.workspaceBundles.findById(task.workspaceBundleId);
      if (bundle && isCompositeWorkspaceBundle(bundle)) return this.prepareCompositeWorkspace(task);
    }
    if (!this.gitWorktreeService) {
      throw new Error(`Task ${task.id} has useWorktree enabled, but GitWorktreeService is not available.`);
    }

    // `task.context.currentPath` is already populated at task-creation time
    // from the owning project's `localFolderPath` (see WorkspaceContext),
    // so it doubles as the repo root we branch/worktree off of — no extra
    // project lookup/relation is needed here.
    const configuredRepoPath = task.context?.currentPath;
    if (!configuredRepoPath) {
      throw new Error(`Task ${task.id} has useWorktree enabled, but no repository path is configured (task.context.currentPath is empty).`);
    }

    const prepared = this.workspaceLineages ? await this.workspaceLineages.prepareTaskWorkspace(task) : null;
    if (prepared?.lineage.id) await this.workspaceRootIntegration?.synchronizePending(prepared.lineage.id);
    const repoPath = prepared?.lineage.repositoryPath ?? configuredRepoPath;
    const baseRef = prepared?.baseSha ?? task.worktreeBaseBranch ?? undefined;
    // A lineage session owns one mutable workspace shared by every descendant.
    const existingLineageWorkspace =
      prepared?.lineage.activeWorktreePath && prepared.lineage.activeBranch
        ? { path: prepared.lineage.activeWorktreePath, branch: prepared.lineage.activeBranch }
        : null;
    const { path, branch } = existingLineageWorkspace ?? (await this.gitWorktreeService.createWorktree(repoPath, task.id, baseRef));
    await this.repo.update({
      id: task.id,
      worktreeBranch: branch,
      worktreePath: path,
      workspaceLineageId: prepared?.lineage.id,
      workspaceStrategy: prepared?.strategy,
      workspaceBaseSha: prepared?.baseSha,
    });
    const sessionId = prepared ? await this.workspaceLineages?.registerWorktree(task.id, prepared.lineage.id, path, branch) : null;
    const scope =
      task.agencyId && task.projectId && prepared?.baseSha && this.changeScopes
        ? await this.changeScopes.attachTaskWorkspace({
            taskId: task.id,
            projectId: task.projectId,
            repositoryPath: repoPath,
            destinationBranch: prepared.destinationBranch,
            baseSha: prepared.baseSha,
            headSha: prepared.lineage.continuationHeadSha,
            workspacePath: path,
            legacyLineageId: prepared.lineage.id,
          })
        : null;
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.created',
        source: 'workspace',
        payload: {
          repoPath,
          worktreePath: path,
          branch,
          baseBranch: prepared?.destinationBranch ?? (task.worktreeBaseBranch?.trim() || 'main'),
          baseSha: prepared?.baseSha ?? null,
          lineageId: prepared?.lineage.id ?? null,
          sessionId: sessionId ?? prepared?.lineage.activeSessionId ?? null,
          strategy: prepared?.strategy ?? null,
        },
      }),
    );
    return {
      path,
      branch,
      repoPath,
      baseBranch: prepared?.destinationBranch ?? (task.worktreeBaseBranch?.trim() || 'main'),
      lineageId: prepared?.lineage.id,
      sessionId: sessionId ?? prepared?.lineage.activeSessionId ?? undefined,
      baseSha: prepared?.baseSha,
      scopeId: scope?.id,
    };
  }

  private async prepareCompositeWorkspace(task: TaskEntity): Promise<WorktreeExecutionInfo> {
    if (!this.workspaceBundles || !this.workspaceLineageRepository)
      throw new Error(`Task ${task.id} references a workspace bundle, but composite workspace services are unavailable.`);
    const bundle = await this.workspaceBundles.findById(task.workspaceBundleId as string);
    if (!bundle?.activeCompositeRootPath) throw new Error(`Workspace bundle ${task.workspaceBundleId} has no active composite root.`);
    const lineages = await this.workspaceLineageRepository.findByBundleId(bundle.id);
    if (lineages.length === 0) throw new Error(`Workspace bundle ${bundle.id} has no repository lineages.`);
    const members = lineages.map((lineage) => {
      if (!lineage.activeWorktreePath || !lineage.activeBranch) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
      return {
        repositoryId: lineage.repositoryId ?? lineage.id,
        repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
        repoPath: lineage.repositoryPath,
        path: lineage.activeWorktreePath,
        branch: lineage.activeBranch,
        baseBranch: lineage.destinationBranch,
        baseSha: lineage.continuationHeadSha || lineage.baseSha,
        lineageId: lineage.id,
        sessionId: lineage.activeSessionId ?? undefined,
      };
    });
    const primary = members[0];
    if (!primary) throw new Error(`Workspace bundle ${bundle.id} has no primary repository.`);
    const workspaceFiles = await this.compositeWorkspaceFiles?.prepare({
      projectRoot: bundle.sourceRootPath,
      workspaceRoot: bundle.activeCompositeRootPath,
      repositoryRelativePaths: members.map((member) => member.repositoryRelativePath),
    });
    await this.repo.update({
      id: task.id,
      worktreeBranch: primary.branch,
      worktreePath: bundle.activeCompositeRootPath,
      workspaceBundleId: bundle.id,
      workspaceLineageId: primary.lineageId,
      workspaceBaseSha: primary.baseSha,
    });
    const scope =
      task.agencyId && task.projectId && this.changeScopes
        ? await this.changeScopes.attachTaskWorkspace({
            taskId: task.id,
            projectId: task.projectId,
            repositoryPath: primary.repoPath,
            destinationBranch: primary.baseBranch,
            baseSha: primary.baseSha,
            headSha: primary.baseSha,
            workspacePath: bundle.activeCompositeRootPath,
            legacyLineageId: primary.lineageId,
          })
        : null;
    if (scope && this.changeScopes) {
      for (const member of members) {
        await this.changeScopes.attachRepositoryWorkspace(scope.id, {
          repositoryId: member.repositoryId,
          repositoryRelativePath: member.repositoryRelativePath,
          repositoryPath: member.repoPath,
          workspacePath: member.path,
          workspaceBundleId: bundle.id,
          lineageId: member.lineageId,
          workspaceSessionId: member.sessionId ?? null,
          destinationBranch: member.baseBranch,
          baseSha: member.baseSha,
          headSha: member.baseSha,
        });
      }
      if (workspaceFiles) {
        await this.changeScopes.attachRepositoryWorkspace(scope.id, {
          ...workspaceFiles,
          workspaceBundleId: bundle.id,
          lineageId: null,
          workspaceSessionId: null,
          headSha: workspaceFiles.baseSha,
        });
      }
    }
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.created',
        source: 'workspace',
        payload: { bundleId: bundle.id, worktreePath: bundle.activeCompositeRootPath, repositories: members.length },
      }),
    );
    const claimed: string[] = [];
    try {
      for (const member of members) {
        if (!(await this.workspaceLineageRepository.claimContinuation(member.lineageId, task.id))) {
          throw new Error(`Composite workspace ${bundle.id} is already in use by another task.`);
        }
        claimed.push(member.lineageId);
      }
    } catch (error) {
      await Promise.all(claimed.map((lineageId) => this.workspaceLineageRepository?.releaseContinuation(lineageId, task.id)));
      throw error;
    }
    return {
      path: bundle.activeCompositeRootPath,
      branch: primary.branch,
      repoPath: bundle.sourceRootPath,
      baseBranch: primary.baseBranch,
      lineageId: primary.lineageId,
      sessionId: primary.sessionId,
      baseSha: primary.baseSha,
      scopeId: scope?.id,
      bundleId: bundle.id,
      members,
      workspaceFiles,
    };
  }

  private async traceSafely(taskId: string, operation: () => Promise<unknown> | undefined): Promise<void> {
    try {
      await operation();
    } catch (error) {
      this.logger.warn(`taskId="${taskId}" diagnostic trace failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private buildExecutionContext(task: TaskEntity, worktreeInfo: WorktreeExecutionInfo): WorkspaceContext {
    return {
      ...(task.context ?? {}),
      currentPath: worktreeInfo.path,
      worktree: {
        repoPath: worktreeInfo.repoPath,
        worktreePath: worktreeInfo.path,
        branch: worktreeInfo.branch,
        baseBranch: worktreeInfo.baseBranch,
        taskId: task.id,
      },
    };
  }

  private async finalizeWorktreeExecution(
    task: TaskEntity,
    worktreeInfo: WorktreeExecutionInfo,
    input: {
      executionAttemptId: string;
      executionOutput: string;
      terminalStatus: TaskStatus;
      usage: { tokensIn: number; tokensOut: number; costUsd: number | null };
    },
  ): Promise<{ outputSuffix: string; agentFinalReport: string; worktreeHeadSha: string; worktreePersistedAt: Date; taskRevisionId: string | null }> {
    if (worktreeInfo.bundleId && worktreeInfo.members?.length) {
      await this.refreshCompositeMembers(worktreeInfo);
      const operation = () => this.finalizeCompositeWorkspace(task, worktreeInfo, input);
      return this.workspaceGitQueue
        ? this.workspaceGitQueue.runExclusiveMany(
            [`bundle:${worktreeInfo.bundleId}`, ...worktreeInfo.members.map((member) => member.sessionId ?? member.lineageId)],
            operation,
          )
        : operation();
    }
    if (worktreeInfo.lineageId && this.workspaceGitQueue) {
      return this.workspaceGitQueue.runExclusive(worktreeInfo.sessionId ?? worktreeInfo.lineageId, () =>
        this.finalizeWorktreeExecutionSerialized(task, worktreeInfo, input),
      );
    }
    return this.finalizeWorktreeExecutionSerialized(task, worktreeInfo, input);
  }

  private async refreshCompositeMembers(worktreeInfo: WorktreeExecutionInfo): Promise<void> {
    if (!worktreeInfo.bundleId || !worktreeInfo.members || !this.workspaceLineageRepository) return;
    const latestLineages = await this.workspaceLineageRepository.findByBundleId(worktreeInfo.bundleId);
    if (!latestLineages.length) return;
    const existingByLineage = new Map(worktreeInfo.members.map((member) => [member.lineageId, member]));
    worktreeInfo.members = latestLineages.map((lineage) => {
      const existing = existingByLineage.get(lineage.id);
      if (existing) return existing;
      if (!lineage.activeWorktreePath || !lineage.activeBranch) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
      return {
        repositoryId: lineage.repositoryId ?? lineage.id,
        repositoryRelativePath: lineage.repositoryRelativePath ?? '.',
        repoPath: lineage.repositoryPath,
        path: lineage.activeWorktreePath,
        branch: lineage.activeBranch,
        baseBranch: lineage.destinationBranch,
        baseSha: lineage.continuationHeadSha || lineage.baseSha,
        lineageId: lineage.id,
        sessionId: lineage.activeSessionId ?? undefined,
      };
    });
  }

  private async finalizeCompositeWorkspace(
    task: TaskEntity,
    worktreeInfo: WorktreeExecutionInfo,
    input: {
      executionAttemptId: string;
      executionOutput: string;
      terminalStatus: TaskStatus;
      usage: { tokensIn: number; tokensOut: number; costUsd: number | null };
    },
  ): Promise<{ outputSuffix: string; agentFinalReport: string; worktreeHeadSha: string; worktreePersistedAt: Date; taskRevisionId: string | null }> {
    if (!this.gitWorktreeService || !this.workspaceLineages || !this.taskRevisionSets || !worktreeInfo.bundleId || !worktreeInfo.members?.length)
      throw new Error(`Composite workspace ${worktreeInfo.bundleId ?? 'unknown'} cannot be finalized because required services are unavailable.`);
    const executionStatus =
      input.terminalStatus === TaskStatus.FAILED
        ? TaskRevisionExecutionStatus.FAILED
        : input.terminalStatus === TaskStatus.CANCELLED
          ? TaskRevisionExecutionStatus.CANCELLED
          : TaskRevisionExecutionStatus.COMPLETED;
    let revisionSet = await this.taskRevisionSets.findByExecutionAttempt(task.id, input.executionAttemptId);
    if (!revisionSet) {
      revisionSet = await this.taskRevisionSets.create({
        taskId: task.id,
        attempt: await this.taskRevisionSets.nextAttempt(task.id),
        executionAttemptId: input.executionAttemptId,
        workspaceBundleId: worktreeInfo.bundleId,
        status: TaskRevisionSetStatus.OPEN,
        executionStatus,
        expectedMemberCount: worktreeInfo.members.length,
        capturedMemberCount: 0,
      });
    }
    const commitMessage = `Lilka task ${task.id.slice(0, 8)}: persist uncommitted changes`;
    const existingRevisions = this.taskRevisionRepository ? await this.taskRevisionRepository.findByRevisionSetId(revisionSet.id) : [];
    const revisions: TaskRevisionEntity[] = [...existingRevisions];
    let primaryGitState: Awaited<ReturnType<GitWorktreeService['persistBranchChanges']>> | null = null;
    try {
      if (worktreeInfo.workspaceFiles) {
        await this.gitWorktreeService.persistBranchChanges(worktreeInfo.workspaceFiles.workspacePath, commitMessage);
      }
      for (const member of worktreeInfo.members) {
        const existingRevision = existingRevisions.find((revision) => revision.lineageId === member.lineageId);
        if (existingRevision) {
          primaryGitState ??= {
            previousHeadSha: existingRevision.baseSha,
            headSha: existingRevision.headSha,
            committed: existingRevision.baseSha !== existingRevision.headSha,
          };
          continue;
        }
        const gitState = await this.gitWorktreeService.persistBranchChanges(member.path, commitMessage);
        primaryGitState ??= gitState;
        const revision = await this.workspaceLineages.recordRevision({
          task,
          executionAttemptId: input.executionAttemptId,
          lineageId: member.lineageId,
          revisionSetId: revisionSet.id,
          attempt: revisionSet.attempt,
          baseSha: gitState.previousHeadSha,
          observedStartSha: member.baseSha,
          headSha: gitState.headSha,
          branch: member.branch,
          worktreePath: member.path,
          executionStatus,
        });
        revisions.push(revision);
        await this.workspaceRootIntegration?.integrateRevision(revision.id);
        await this.taskRevisionSets.update(revisionSet.id, { capturedMemberCount: revisions.length });
      }
      await this.taskRevisionSets.update(revisionSet.id, { status: TaskRevisionSetStatus.COMPLETE, capturedMemberCount: revisions.length });
      await this.workspaceBundlePromotions?.ensure(revisionSet.id, worktreeInfo.bundleId, revisions);
    } catch (error) {
      await this.taskRevisionSets.update(revisionSet.id, {
        status: revisions.length ? TaskRevisionSetStatus.PARTIAL : TaskRevisionSetStatus.FAILED,
        capturedMemberCount: revisions.length,
      });
      throw error;
    }
    if (!primaryGitState) throw new Error(`Composite workspace ${worktreeInfo.bundleId} produced no Git state.`);
    const worktreePersistedAt = new Date();
    const refreshedTask = (await this.repo.findById(task.id)) ?? task;
    const agentFinalReport = this.taskFinalReportService
      ? await this.taskFinalReportService.generateFinalReport({
          task: refreshedTask,
          worktreeInfo,
          terminalStatus: input.terminalStatus,
          gitState: primaryGitState,
          executionOutput: input.executionOutput,
        })
      : buildTaskFinalReportFallback({
          task: refreshedTask,
          worktreeInfo,
          terminalStatus: input.terminalStatus,
          gitState: primaryGitState,
          executionOutput: input.executionOutput,
        });
    const primaryRevision = revisions[0] ?? null;
    await this.repo.update({
      id: task.id,
      agentFinalReport,
      worktreeHeadSha: primaryGitState.headSha,
      worktreePersistedAt,
      worktreePath: worktreeInfo.path,
      taskRevisionId: primaryRevision?.id ?? null,
    });
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.persisted',
        source: 'workspace',
        payload: {
          bundleId: worktreeInfo.bundleId,
          revisionSetId: revisionSet.id,
          revisions: revisions.map((revision) => ({ revisionId: revision.id, lineageId: revision.lineageId, headSha: revision.headSha })),
          persistedAt: worktreePersistedAt,
        },
      }),
    );
    return {
      outputSuffix: `\n\n[Lilka] Revisão composta ${revisionSet.id.slice(0, 8)} criada e integrada automaticamente em ${revisions.length} repositório(s). As worktrees foram preservadas para continuidade e autoria.`,
      agentFinalReport,
      worktreeHeadSha: primaryGitState.headSha,
      worktreePersistedAt,
      taskRevisionId: primaryRevision?.id ?? null,
    };
  }

  private async finalizeWorktreeExecutionSerialized(
    task: TaskEntity,
    worktreeInfo: WorktreeExecutionInfo,
    input: {
      executionAttemptId: string;
      executionOutput: string;
      terminalStatus: TaskStatus;
      usage: { tokensIn: number; tokensOut: number; costUsd: number | null };
    },
  ): Promise<{ outputSuffix: string; agentFinalReport: string; worktreeHeadSha: string; worktreePersistedAt: Date; taskRevisionId: string | null }> {
    if (!this.gitWorktreeService) {
      return { outputSuffix: '', agentFinalReport: '', worktreeHeadSha: '', worktreePersistedAt: new Date(), taskRevisionId: null };
    }

    let outputSuffix = '';
    const commitMessage = `Lilka task ${task.id.slice(0, 8)}: persist uncommitted changes`;
    const gitState = await this.gitWorktreeService.persistBranchChanges(worktreeInfo.path, commitMessage);
    const worktreePersistedAt = new Date();

    const refreshedTask = (await this.repo.findById(task.id)) ?? task;
    const reportInput = {
      task: refreshedTask,
      worktreeInfo,
      terminalStatus: input.terminalStatus,
      gitState,
      executionOutput: input.executionOutput,
    };
    const agentFinalReport = this.taskFinalReportService
      ? await this.taskFinalReportService.generateFinalReport(reportInput)
      : buildTaskFinalReportFallback(reportInput);

    const revision = worktreeInfo.lineageId
      ? await this.workspaceLineages?.recordRevision({
          task,
          executionAttemptId: input.executionAttemptId,
          lineageId: worktreeInfo.lineageId,
          baseSha: gitState.previousHeadSha,
          observedStartSha: worktreeInfo.baseSha ?? gitState.previousHeadSha,
          headSha: gitState.headSha,
          branch: worktreeInfo.branch,
          worktreePath: worktreeInfo.path,
          executionStatus:
            input.terminalStatus === TaskStatus.FAILED
              ? TaskRevisionExecutionStatus.FAILED
              : input.terminalStatus === TaskStatus.CANCELLED
                ? TaskRevisionExecutionStatus.CANCELLED
                : TaskRevisionExecutionStatus.COMPLETED,
          validationSummary: agentFinalReport,
          kind: task.workspaceReconciliationRequestId ? TaskRevisionKind.CONFLICT_RESOLUTION : TaskRevisionKind.AGENT_CHANGE,
        })
      : null;
    const retainsWorkspace = Boolean(revision);
    if (revision) await this.workspaceRootIntegration?.integrateRevision(revision.id);

    try {
      if (retainsWorkspace) {
        outputSuffix += `\n\n[Lilka] Revisão imutável ${revision?.id.slice(0, 8)} criada em ${gitState.headSha.slice(0, 8)} e integrada automaticamente. A worktree foi preservada para continuidade e autoria.`;
      } else if (task.worktreeCompletionAction === 'merge_local') {
        const destinationIsDirty = await this.gitWorktreeService.hasUncommittedChanges(worktreeInfo.repoPath);
        if (destinationIsDirty) {
          outputSuffix += `\n\n[Lilka] A árvore de destino tem alterações locais. A branch "${worktreeInfo.branch}" foi preservada sem merge para evitar sobrescrever trabalho local.`;
        } else {
          await this.gitWorktreeService.mergeLocal(worktreeInfo.repoPath, worktreeInfo.branch, worktreeInfo.baseBranch);
        }
      } else if (task.worktreeCompletionAction === 'open_pr') {
        const prAgentId = task.prAgentId ?? (await this.resolveLastStepAgentId(task.id)) ?? task.agentId ?? null;
        const hasGithubMcp = prAgentId && this.agentCapabilityResolver ? await this.agentCapabilityResolver.hasGithubPrCapableMcp(prAgentId as UUID) : false;

        if (hasGithubMcp && prAgentId) {
          const result = await this.messageService.generateStepMessage({
            taskId: task.id,
            projectId: task.projectId,
            stepId: null,
            agentId: prAgentId,
            stepName: 'Abrir Pull Request',
            input: `Faça commit de quaisquer mudanças pendentes, push da branch "${worktreeInfo.branch}" para o remote, e abra um Pull Request para a branch "${worktreeInfo.baseBranch}" usando suas ferramentas MCP do GitHub disponíveis. Título e corpo devem resumir o seguinte resultado da task:\n\n${input.executionOutput}`,
            inputSource: 'previous-step-output',
            context: this.buildExecutionContext(task, worktreeInfo),
          });
          accumulateStepUsage(result.usage, input.usage);
        } else {
          outputSuffix += `\n\n[Lilka] Worktree "${worktreeInfo.branch}" criada mas nenhum agente com MCP de GitHub disponível foi encontrado para abrir o PR automaticamente. Abra manualmente a partir dessa branch.`;
        }
      } else {
        outputSuffix += `\n\n[Lilka] Alterações disponíveis na branch "${worktreeInfo.branch}" (worktree removida ao final da execução).`;
      }
    } finally {
      if (!retainsWorkspace) {
        await this.gitWorktreeService.removeWorktree(worktreeInfo.repoPath, worktreeInfo.path);
      }
    }

    await this.repo.update({
      id: task.id,
      agentFinalReport,
      worktreeHeadSha: gitState.headSha,
      worktreePersistedAt,
      worktreePath: retainsWorkspace ? worktreeInfo.path : null,
      taskRevisionId: revision?.id,
    });
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.persisted',
        source: 'workspace',
        payload: {
          branch: worktreeInfo.branch,
          baseBranch: worktreeInfo.baseBranch,
          headSha: gitState.headSha,
          completionAction: task.worktreeCompletionAction,
          lineageId: worktreeInfo.lineageId ?? null,
          revisionId: revision?.id ?? null,
          worktreeRemoved: !retainsWorkspace,
          persistedAt: worktreePersistedAt,
        },
      }),
    );

    return { outputSuffix, agentFinalReport, worktreeHeadSha: gitState.headSha, worktreePersistedAt, taskRevisionId: revision?.id ?? null };
  }

  private async resolveLastStepAgentId(taskId: string): Promise<string | null> {
    const refreshed = await this.repo.findById(taskId);
    const executions = refreshed?.stepExecutions ?? [];
    for (let i = executions.length - 1; i >= 0; i -= 1) {
      if (executions[i].agentId) return executions[i].agentId as string;
    }
    return null;
  }

  private snapshotTaskUpdatePayload(taskId: string, input: Omit<TaskUpdatePayload, 'id'>): TaskUpdatePayload {
    return {
      id: taskId,
      ...input,
      completedStepIds: input.completedStepIds ? [...input.completedStepIds] : undefined,
      stepExecutions: input.stepExecutions
        ? input.stepExecutions.map((record) => ({ ...record, validation: record.validation ? { ...record.validation } : undefined }))
        : undefined,
      agentVersions: input.agentVersions ? input.agentVersions.map((record) => ({ ...record })) : undefined,
    };
  }

  private async persistTaskUpdate(input: TaskUpdatePayload): Promise<TaskEntity | null> {
    const refreshed = await this.repo.update(input);
    if (refreshed) {
      await this.notifyUpdated(refreshed);
      this.liveEvents.publishTask(refreshed);
    }
    return refreshed;
  }

  private async persistVersionSnapshot(taskId: string, agencyId: string, steps: ExecutableAgencyStep[]): Promise<void> {
    const versions = await this.agencyVersionQuery.queryByAgency(agencyId);
    const current = versions.find((version) => version.isCurrent) ?? versions[0] ?? null;
    const agentVersions: AgentVersionSnapshot[] = steps.map((step) => ({
      stepId: step.id,
      agentId: step.agent?.id ?? null,
      agentName: step.agent?.name ?? null,
      agentVersionId: null,
      agentVersionLabel: 'v1',
    }));
    await this.repo.update({
      id: taskId,
      agencyVersionId: current?.id ?? null,
      agencyVersionLabel: current?.versionLabel ?? 'draft',
      agentVersions,
    });
  }

  private async notifyUpdated(task: TaskEntity): Promise<void> {
    await this.taskLifecycleNotifier.notifyUpdated(task);
    await this.runReadyPendingTasks(task.id);
  }

  private async runReadyPendingTasks(sourceTaskId: string): Promise<void> {
    if (!this.taskDependencyService) return;

    const readyTaskIds = await this.taskDependencyService.tryRunPending();
    for (const taskId of readyTaskIds) {
      if (taskId === sourceTaskId) continue;
      this.execute(taskId).catch((error) => {
        const stack = error instanceof Error ? error.stack || error.message : String(error);
        this.logger.error(`Execution error for task ${taskId}: ${stack}`, error);
      });
    }
  }
}
