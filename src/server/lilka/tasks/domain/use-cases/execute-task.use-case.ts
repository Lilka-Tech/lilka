import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import type { WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyContract } from '../contracts/agency.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import { TaskEntity } from '../entities/task.entity';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import { TaskRepository } from '../repositories/task.repository';
import { CommandTaskValidationService } from '../services/command-task-validation.service';
import { QualityGateEvaluator } from '../services/quality-gate-evaluator.service';
import { captureWorkspaceDirtySnapshot } from '../services/station-handoff-evidence.helper';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskDependencyService } from '../services/task-dependency.service';
import { resolveExecutionCheckpoint, stripStaleRunningStepExecutions } from '../services/task-execution-checkpoint.service';
import { TASK_EXECUTION_HEARTBEAT_INTERVAL_MS } from '../services/task-execution-lease.constants';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskStepTraversalService } from '../services/task-step-traversal.service';
import { TaskTerminalService } from '../services/task-terminal.service';
import { accumulateStepUsage } from '../services/task-usage.helper';
import type { AgentIdentitySnapshot, PendingHumanGateState, TaskTerminalOutcome, TaskUpdatePayload } from '../types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';

type WorktreeExecutionInfo = {
  path: string;
  branch: string;
  repoPath: string;
  baseBranch: string;
  managed: boolean;
  sessionId?: string;
  baseSha?: string;
  repositoryId?: string;
  members?: Array<{
    repositoryId: string;
    repositoryRelativePath: string;
    repoPath: string;
    path: string;
    branch: string;
    baseBranch: string;
    baseSha: string;
    managed: boolean;
    sessionId?: string;
  }>;
};

import { frozenMemoryAgency } from '@/server/lilka/memories/domain/services/frozen-memory-agency';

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
    private readonly qualityGateEvaluator: QualityGateEvaluator,
    private readonly stepPrep: StepPreparationService,
    private readonly taskStepTraversal: TaskStepTraversalService,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    private readonly worktrees: WorktreeService,
    @Optional() private readonly taskDependencyService?: TaskDependencyService,
    @Optional() readonly _agentCapabilityResolver?: AgentCapabilityResolverService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional() private readonly taskTerminal?: TaskTerminalService,
    @Optional() private readonly graphTopology?: AgencyGraphTopologyService,
    private readonly commandTasks?: CommandTaskValidationService,
  ) {}

  async execute(taskId: string): Promise<void> {
    assertGenerationAllowed('queued_task_execution');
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
    const priorTokensIn = task.tokensIn ?? 0;
    const priorTokensOut = task.tokensOut ?? 0;
    const priorCostUsd = task.costUsd ?? null;
    const priorDurationMs = task.durationMs ?? 0;
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null as number | null, costStatus: undefined as 'local' | 'calculated' | 'unavailable' | undefined };
    let worktreeInfo: WorktreeExecutionInfo | null = null;
    let executionResult: {
      text: string;
      terminalStatus?: TaskStatus;
      terminalOutcome?: TaskTerminalOutcome;
      pausedAtHumanGate?: PendingHumanGateState | null;
    } | null = null;
    let terminalStatus: TaskStatus = TaskStatus.COMPLETED;
    let outputSuffix = '';
    let caughtError: unknown = null;

    try {
      if (task.type === TaskType.COMMAND) {
        if (!this.commandTasks) throw new Error('Command task validation is unavailable');
        await this.commandTasks.validate(task);
      }
      worktreeInfo = await this.prepareWorktree(task);
      executionResult = await this.runExecution(task, usage, abortController.signal, worktreeInfo, runnerId);
      if (executionResult.pausedAtHumanGate) {
        terminalStatus = TaskStatus.WAITING_HUMAN;
      } else {
        terminalStatus = executionResult.terminalStatus ?? TaskStatus.COMPLETED;
      }
    } catch (err) {
      caughtError = err;
      if (isTaskCancelledError(err)) {
        terminalStatus = TaskStatus.CANCELLED;
      } else {
        terminalStatus = TaskStatus.FAILED;
      }
    } finally {
      if (worktreeInfo && terminalStatus !== TaskStatus.WAITING_HUMAN) {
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
        } catch (finalizeErr) {
          this.logger.error(`Task ${task.id} worktree finalization failed: ${finalizeErr}`);
          const finalizeMessage = finalizeErr instanceof Error ? finalizeErr.message : String(finalizeErr);
          outputSuffix += `\n\n[Lilka] Falha na finalização do worktree: ${finalizeMessage}`;
          if (!caughtError) {
            terminalStatus = TaskStatus.FAILED;
          }
        }
      }
      this.abortRegistry.unregister(task.id);
      stopLeaseHeartbeat();
    }

    if (!caughtError && executionResult?.pausedAtHumanGate) {
      const gate = executionResult.pausedAtHumanGate;
      try {
        await this.repo.update({
          id: task.id,
          status: TaskStatus.WAITING_HUMAN,
          stepId: gate.stepId,
          pendingHumanGate: gate,
          pendingResumeRoute: null,
        });
        await this.repo.updateExecutionMetrics(task.id, {
          tokensIn: priorTokensIn + usage.tokensIn || null,
          tokensOut: priorTokensOut + usage.tokensOut || null,
          costUsd: priorCostUsd !== null || usage.costUsd !== null ? (priorCostUsd ?? 0) + (usage.costUsd ?? 0) : null,
          costStatus: usage.costStatus ?? task.costStatus ?? null,
          durationMs: priorDurationMs + (Date.now() - startedAt),
        });
        await this.releaseExecutionLease(task.id, runnerId);
        await this.traceSafely(task.id, () =>
          this.executionTraces?.appendTaskEvent(task.id, {
            type: 'task.human_gate.paused',
            source: 'step',
            payload: { taskId: task.id, stepId: gate.stepId, stepName: gate.stepName, attempt: gate.attempt },
          }),
        );
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          await this.notifyUpdated(refreshed);
          this.liveEvents.publishTask(refreshed);
        }
        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.waiting_human',
          type: 'human-gate-waiting',
          taskId: task.id,
          stepId: gate.stepId,
          stepName: gate.stepName,
          status: TaskStatus.WAITING_HUMAN,
          attempt: gate.attempt,
          allowedNextStepIds: gate.allowedNextStepIds,
          task: refreshed ?? undefined,
        });
        void this.taskLifecycleNotifier.notifyAwaitingHuman?.(task.id, task.agencyId ?? null, gate);
      } catch (pauseErr) {
        this.logger.error(`Failed to persist human gate pause for task ${task.id}: ${pauseErr instanceof Error ? pauseErr.message : String(pauseErr)}`);
        await this.releaseExecutionLease(task.id, runnerId);
      }
      this.logger.debug(`completed (paused at human gate ${gate.stepName})`);
      return;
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
        tokensIn: priorTokensIn + usage.tokensIn || null,
        tokensOut: priorTokensOut + usage.tokensOut || null,
        costUsd: priorCostUsd !== null || usage.costUsd !== null ? (priorCostUsd ?? 0) + (usage.costUsd ?? 0) : null,
        costStatus: usage.costStatus ?? task.costStatus ?? null,
        durationMs: priorDurationMs + (Date.now() - startedAt),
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
          await this.handleLostExecutionLease(taskId, abortController);
        }
      } catch (error) {
        this.logger.warn(`taskId="${taskId}" failed to persist execution heartbeat: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    const timer = setInterval(() => void heartbeat(), TASK_EXECUTION_HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(timer);
  }

  private async handleLostExecutionLease(taskId: string, controller: AbortController): Promise<void> {
    // Cancellation persists terminal state before publishing events and aborting
    // the model. A heartbeat in that interval must not replace cancellation with
    // a spurious lease failure. A genuinely reassigned/missing task still fails.
    const current = await this.repo.findById(taskId);
    if (controller.signal.aborted) return;
    if (current?.status === TaskStatus.CANCELLED) this.abortRegistry.abort(taskId);
    else this.abortRegistry.abortWithFailure(taskId, 'Task execution lease was lost');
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
      // A server-owned terminal transition clears the running lease. The same
      // accepted attempt may still finish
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
        const cleanSummary = terminal?.summary?.trim() ? terminal.summary.trim() : output;
        await this.taskTerminal.finalize({
          taskId: task.id,
          status,
          summary: cleanSummary,
          output,
          walkthrough: terminal?.walkthrough,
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
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' },
    abortSignal: AbortSignal,
    worktreeInfo?: WorktreeExecutionInfo | null,
    executionAttemptId?: string,
  ): Promise<{ text: string; terminalStatus?: TaskStatus; terminalOutcome?: TaskTerminalOutcome; pausedAtHumanGate?: PendingHumanGateState | null }> {
    // When running inside an isolated worktree, every downstream read of
    // `task.context`/`runtime.task.context` (both here and inside
    // TaskStepTraversalService) must see the worktree path instead of the
    // original repo path. Rather than threading an extra parameter through
    // every step-execution call, we swap in a shallow-cloned task whose
    // `context.currentPath` points at the worktree — everything else
    // (`id`, `stepExecutions`, `attachments`, ...) stays identical by
    // reference/value, so downstream code is unaffected.
    const executionTask: TaskEntity = worktreeInfo ? ({ ...task, context: this.buildExecutionContext(task, worktreeInfo) } as TaskEntity) : task;

    if (executionTask.type === TaskType.AGENT || executionTask.type === TaskType.COMMAND) {
      return { text: await this.runAgentExecution(executionTask, usage, abortSignal) };
    }
    if (!executionTask.agencyId) throw new Error(`Task ${executionTask.id} has no agencyId`);

    const frozenGraph = frozenMemoryAgency(executionTask.triggerExecution?.curation);
    if (!frozenGraph) await this.agencyFinalStepService.ensureTerminalSteps(executionTask.agencyId as UUID);
    let agency = await this.agencyService.queryAgencyById(executionTask.agencyId);
    if (!agency) throw new Error(`Line ${executionTask.agencyId} not found`);
    if (frozenGraph) agency = { ...agency, ...frozenGraph };

    const completedStepIds = new Set(executionTask.completedStepIds ?? []);
    const checkpointRecords = executionTask.stepExecutions ?? [];
    const stepExecutions = stripStaleRunningStepExecutions(checkpointRecords);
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
    const allRootSteps = steps.filter((step) => !step.parentId).sort((left, right) => left.id.localeCompare(right.id));
    const finalStepId = this.agencyFinalStepService.resolveFinalStepId(allRootSteps);
    const failStepId = this.agencyFinalStepService.resolveFailStepId(allRootSteps);
    this.graphTopology?.validate(agency);
    let entryStepId = executionTask.startStepId ?? agency.entryStepId;
    const hookWorkflow = executionTask.triggerExecution;
    if (hookWorkflow?.workflowMode === 'simple' && hookWorkflow.stepIds?.length) {
      const stepById = new Map(steps.map((step) => [step.id, step]));
      const selected = hookWorkflow.stepIds.map((id) => stepById.get(id)).filter((step): step is ExecutableAgencyStep => Boolean(step));
      if (selected.length > 0) {
        for (let index = 0; index < selected.length; index += 1) {
          const step = selected[index]!;
          const nextId = selected[index + 1]?.id ?? finalStepId;
          step.allowedNextStepIds = nextId ? [nextId] : [];
        }
        entryStepId = selected[0]!.id;
      }
    }
    if (!entryStepId) throw new Error(`Line "${agency.name}" has no explicit entryStationId.`);
    const requestedStartIndex = allRootSteps.findIndex(
      (step) => step.id === entryStepId && !isTerminalStepKind(step.stepKind) && this.stepPrep.isExecutableStep(step),
    );
    if (requestedStartIndex < 0) throw new Error(`Line entry station ${entryStepId} is not an executable root station.`);

    this.logger.info(
      `Agency execution prepared: ${JSON.stringify({
        taskId: executionTask.id,
        agencyId: agency.id,
        rootStepCount: allRootSteps.length,
        rootSteps: allRootSteps.map((step) => ({ id: step.id, name: step.name, stepKind: step.stepKind ?? 'normal' })),
        entryStepId,
        finalStepId,
        failStepId,
      })}`,
    );

    if (allRootSteps.filter((step) => !isTerminalStepKind(step.stepKind) && this.stepPrep.isExecutableStep(step)).length === 0) {
      throw new Error(`Line "${agency.name}" has no executable stations. Assign agents, sub-lines, or parallel branches before running tasks.`);
    }

    await this.persistVersionSnapshot(executionTask.id, agency.id, this.stepPrep.flattenSteps(allRootSteps));

    const checkpoint = resolveExecutionCheckpoint(allRootSteps, checkpointRecords, executionTask.input ?? '', {
      entryStepId,
      resumeStepId: executionTask.stepId,
      currentAgencyId: agency.id,
      invocationDepth: 0,
      pendingResumeRoute: executionTask.pendingResumeRoute ?? null,
    });

    const initialWorkspaceBaseline = await captureWorkspaceDirtySnapshot(executionTask.context?.currentPath, abortSignal);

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
      invocationPath: [],
      messageService: this.messageService,
      initialWorkspaceBaseline,
      pendingResumeRoute: executionTask.pendingResumeRoute ?? null,
      commitTerminalOutcome:
        this.taskTerminal && executionAttemptId
          ? async (outcome) => {
              const committed = await this.taskTerminal?.finalize({
                taskId: executionTask.id,
                status: outcome.status === 'completed' ? TaskStatus.COMPLETED : outcome.status === 'cancelled' ? TaskStatus.CANCELLED : TaskStatus.FAILED,
                summary: outcome.summary,
                walkthrough: outcome.walkthrough,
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

    const { output, bypasses, routedToChildTasks, taskOutcome, pausedAtHumanGate } = await this.taskStepTraversal.executeStepSequence(
      runtime,
      allRootSteps,
      checkpoint.input,
      {
        finalStepId,
        failStepId,
        continuousLoop: Boolean(agency.continuousLoop),
        initialStepIndex: checkpoint.stepIndex,
        initialPendingFinalLabel: checkpoint.pendingFinalLabel,
        initialPendingTerminalWalkthrough: checkpoint.pendingTerminalWalkthrough,
        initialPendingHandoffArtifacts: checkpoint.pendingHandoffArtifacts,
        consumedResumeRoute: checkpoint.consumedResumeRoute,
      },
    );

    if (pausedAtHumanGate) {
      return { text: '', pausedAtHumanGate };
    }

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
      throw new Error(`Task ${executionTask.id} completed without executing any line stations.`);
    }

    if (!routedToChildTasks && completedExecutions.length > 0 && completedExecutions.every((record) => !record.output?.trim()) && !output.trim()) {
      throw new Error(`Task ${executionTask.id} completed without generating any station output.`);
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
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!task.agentId) throw new Error(`Agent task ${task.id} has no agentId`);
    const startedAt = new Date().toISOString();
    const stepId = `agent:${task.agentId}`;
    const stepExecutions: NonNullable<TaskEntity['stepExecutions']> = [
      ...stripStaleRunningStepExecutions(task.stepExecutions ?? []),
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
        commandId: task.type === TaskType.COMMAND ? task.commandId : null,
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
    const selection = task.workspaceSelection;
    if (!selection?.members.length) {
      if (task.projectId) {
        // Resolve from the configured project, never an arbitrary task context path.
        // An empty selection is valid only when that project has no Git repositories.
        const currentPath = await this.worktrees.resolveProjectExecutionPath(task.projectId, 'task', task.id, selection ?? { version: 1, members: [] });
        task.context = { ...(task.context ?? {}), currentPath };
      }
      return null;
    }
    const preparedPath = await this.worktrees.resolveExecutionPath('task', task.id, selection);
    const primary = selection.members[0];
    const snapshotMembers = await Promise.all(
      selection.members.map(async (member) => {
        const head = await ExecHelper.execFile('git', ['rev-parse', 'HEAD'], { cwd: member.worktreePath, timeout: 8_000 });
        const headSha = head.stdout.trim();
        return { repositoryPath: member.repositoryPath, worktreePath: member.worktreePath, branch: member.branch, baseSha: member.baseSha ?? headSha, headSha };
      }),
    );
    const baseSha = snapshotMembers[0].baseSha;
    await this.repo.update({
      id: task.id,
      workspaceExecutionSnapshot: { version: 1, members: snapshotMembers },
      // Compatibility fields remain readable until the contract migration is complete.
      worktreePath: preparedPath,
      worktreeBranch: primary.branch,
      workspaceBaseSha: baseSha,
      worktreeHeadSha: snapshotMembers[0].headSha,
    });
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.created',
        source: 'workspace',
        payload: { worktreePath: preparedPath, repositories: selection.members.length },
      }),
    );
    const managed = selection.members.some((member) => member.managed === true);
    return {
      path: preparedPath,
      branch: primary.branch,
      repoPath: primary.repositoryPath,
      baseBranch: primary.branch,
      managed,
      baseSha,
      repositoryId: primary.repositoryPath,
      members: selection.members.map((member) => ({
        repositoryId: member.repositoryPath,
        repositoryRelativePath: member.repositoryRelativePath,
        repoPath: member.repositoryPath,
        path: member.worktreePath,
        branch: member.branch,
        baseBranch: member.branch,
        baseSha,
        managed: member.managed === true,
      })),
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
      usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' };
    },
  ): Promise<{ outputSuffix: string; worktreeHeadSha: string; worktreePersistedAt: Date; taskRevisionId: string | null }> {
    const worktreePersistedAt = new Date();
    const headResult = await ExecHelper.execFile('git', ['rev-parse', 'HEAD'], { cwd: worktreeInfo.members?.[0]?.path ?? worktreeInfo.path, timeout: 8_000 });
    const headSha = headResult.stdout.trim() || worktreeInfo.baseSha || '';
    await this.repo.update({
      id: task.id,
      // Kept null for compatibility with databases that still contain the
      // legacy column. Finalization must not make an extra model call.
      agentFinalReport: null,
      worktreeHeadSha: headSha,
      worktreePersistedAt,
      worktreePath: worktreeInfo.path,
      taskRevisionId: null,
    });
    await this.traceSafely(task.id, () =>
      this.executionTraces?.appendTaskEvent(task.id, {
        type: 'workspace.persisted',
        source: 'workspace',
        payload: { worktreePath: worktreeInfo.path, memberCount: worktreeInfo.members?.length ?? 1, persistedAt: worktreePersistedAt },
      }),
    );
    const hasManagedWorktree = worktreeInfo.managed === true || Boolean(worktreeInfo.members?.some((member) => member.managed === true));
    return {
      outputSuffix: hasManagedWorktree ? `\n\n[Lilka] Workspace mantido em ${worktreeInfo.path}; nenhuma integração automática foi executada.` : '',
      worktreeHeadSha: headSha,
      worktreePersistedAt,
      taskRevisionId: null,
    };
  }

  private snapshotTaskUpdatePayload(taskId: string, input: Omit<TaskUpdatePayload, 'id'>): TaskUpdatePayload {
    return {
      id: taskId,
      ...input,
      completedStepIds: input.completedStepIds ? [...input.completedStepIds] : undefined,
      stepExecutions: input.stepExecutions
        ? input.stepExecutions.map((record) => ({
            ...record,
            artifacts: record.artifacts ? [...record.artifacts] : record.artifacts,
            validation: record.validation ? { ...record.validation } : undefined,
          }))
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
    const agentVersions: AgentIdentitySnapshot[] = steps.map((step) => ({
      stepId: step.id,
      agentId: step.agent?.id ?? null,
      agentName: step.agent?.name ?? null,
    }));
    await this.repo.update({
      id: taskId,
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
