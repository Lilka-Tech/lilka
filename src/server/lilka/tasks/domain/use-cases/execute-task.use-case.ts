import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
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
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskStepTraversalService } from '../services/task-step-traversal.service';
import { accumulateStepUsage } from '../services/task-usage.helper';
import type { AgentVersionSnapshot, TaskUpdatePayload } from '../types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';

type WorktreeExecutionInfo = { path: string; branch: string; repoPath: string };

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
    @Optional() private readonly agentCapabilityResolver?: AgentCapabilityResolverService,
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== TaskStatus.PENDING) {
      this.logger.info(`completed`);
      return;
    }

    const abortController = this.abortRegistry.register(task.id, TaskAbortRegistryService.DEFAULT_STEP_TIMEOUT_MS);
    await this.updateStatus(task, TaskStatus.RUNNING);
    const startedAt = Date.now();
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null as number | null };

    try {
      const worktreeInfo = await this.prepareWorktree(task);

      let output = await this.runExecution(task, usage, abortController.signal, worktreeInfo);
      const terminalStatus = output.terminalStatus;

      if (worktreeInfo) {
        output = { ...output, text: await this.finalizeWorktree(task, worktreeInfo, output.text, usage) };
      }

      await this.updateStatus(task, terminalStatus ?? TaskStatus.COMPLETED, output.text);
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
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          await this.notifyUpdated(refreshed);
          this.liveEvents.publishTask(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
      } else {
        const errorMessage = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          await this.updateStatus(task, TaskStatus.FAILED);
          void this.taskLifecycleNotifier.notifyFailed(task.id, task.agencyId ?? null);
        } catch (updateErr) {
          this.logger.error(`Failed to update task ${task.id} status to failed: ${updateErr}`);
        }

        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.failed',
          type: 'error',
          taskId: task.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      this.abortRegistry.unregister(task.id);
    }
    this.logger.info(`completed`);
  }

  private async updateStatus(task: TaskEntity, status: TaskEntity['status'], output?: string | null): Promise<void> {
    this.logger.info(`input=taskId="${task.id}", status="${status}"`);
    task.status = status;
    if (output !== undefined) {
      task.output = output;
    }
    await this.repo.updateExecutionState(task.id, status, output);

    const refreshed = await this.repo.findById(task.id);
    if (refreshed) {
      await this.notifyUpdated(refreshed);
      this.liveEvents.publishTask(refreshed);
      if (status === TaskStatus.COMPLETED) {
        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.completed',
          type: 'done',
          taskId: task.id,
          status,
        });
      } else if (status === TaskStatus.CANCELLED) {
        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.cancelled',
          type: 'done',
          taskId: task.id,
          status,
        });
      }
    }
    this.logger.info(`completed`);
  }

  private async runExecution(
    task: TaskEntity,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
    worktreeInfo?: WorktreeExecutionInfo | null,
  ): Promise<{ text: string; terminalStatus?: TaskStatus }> {
    // When running inside an isolated worktree, every downstream read of
    // `task.context`/`runtime.task.context` (both here and inside
    // TaskStepTraversalService) must see the worktree path instead of the
    // original repo path. Rather than threading an extra parameter through
    // every step-execution call, we swap in a shallow-cloned task whose
    // `context.currentPath` points at the worktree — everything else
    // (`id`, `stepExecutions`, `attachments`, ...) stays identical by
    // reference/value, so downstream code is unaffected.
    const executionTask: TaskEntity = worktreeInfo ? ({ ...task, context: { ...(task.context ?? {}), currentPath: worktreeInfo.path } } as TaskEntity) : task;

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
      return { text: finalOutput, terminalStatus: this.mapOutcomeLabelToStatus(taskOutcome.label) };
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
    if (!this.gitWorktreeService) {
      throw new Error(`Task ${task.id} has useWorktree enabled, but GitWorktreeService is not available.`);
    }

    // `task.context.currentPath` is already populated at task-creation time
    // from the owning project's `localFolderPath` (see WorkspaceContext),
    // so it doubles as the repo root we branch/worktree off of — no extra
    // project lookup/relation is needed here.
    const repoPath = task.context?.currentPath;
    if (!repoPath) {
      throw new Error(`Task ${task.id} has useWorktree enabled, but no repository path is configured (task.context.currentPath is empty).`);
    }

    const { path, branch } = await this.gitWorktreeService.createWorktree(repoPath, task.id, task.worktreeBaseBranch ?? undefined);
    await this.repo.update({ id: task.id, worktreeBranch: branch, worktreePath: path });
    return { path, branch, repoPath };
  }

  private async finalizeWorktree(
    task: TaskEntity,
    worktreeInfo: WorktreeExecutionInfo,
    output: string,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
  ): Promise<string> {
    if (!this.gitWorktreeService) return output;

    let finalOutput = output;
    try {
      if (task.worktreeCompletionAction === 'merge_local') {
        await this.gitWorktreeService.mergeLocal(worktreeInfo.repoPath, worktreeInfo.branch, task.worktreeBaseBranch ?? '');
      } else if (task.worktreeCompletionAction === 'open_pr') {
        const prAgentId = task.prAgentId ?? (await this.resolveLastStepAgentId(task.id)) ?? task.agentId ?? null;
        const hasGithubMcp = prAgentId && this.agentCapabilityResolver ? await this.agentCapabilityResolver.hasGithubPrCapableMcp(prAgentId as UUID) : false;

        if (hasGithubMcp && prAgentId) {
          const baseBranch = task.worktreeBaseBranch || 'main';
          const result = await this.messageService.generateStepMessage({
            taskId: task.id,
            stepId: null,
            agentId: prAgentId,
            stepName: 'Abrir Pull Request',
            input: `Faça commit de quaisquer mudanças pendentes, push da branch "${worktreeInfo.branch}" para o remote, e abra um Pull Request para a branch "${baseBranch}" usando suas ferramentas MCP do GitHub disponíveis. Título e corpo devem resumir o seguinte resultado da task:\n\n${output}`,
            inputSource: 'previous-step-output',
            context: { ...(task.context ?? {}), currentPath: worktreeInfo.path },
          });
          accumulateStepUsage(result.usage, usage);
        } else {
          finalOutput += `\n\n[Lilka] Worktree "${worktreeInfo.branch}" criada mas nenhum agente com MCP de GitHub disponível foi encontrado para abrir o PR automaticamente. Abra manualmente a partir dessa branch.`;
        }
      } else {
        finalOutput += `\n\n[Lilka] Alterações disponíveis na branch "${worktreeInfo.branch}" (worktree removida ao final da execução).`;
      }
    } finally {
      await this.gitWorktreeService.removeWorktree(worktreeInfo.repoPath, worktreeInfo.path);
    }
    return finalOutput;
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
