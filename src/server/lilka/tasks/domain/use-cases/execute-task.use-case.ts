import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { AgencyContract } from '../contracts/agency.contract';
import { AgencyVersionQueryContract } from '../contracts/agency-version-query.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import { TaskEntity } from '../entities/task.entity';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import { TaskRepository } from '../repositories/task.repository';
import { QualityGateEvaluator } from '../services/quality-gate-evaluator.service';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskDependencyService } from '../services/task-dependency.service';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskStepTraversalService } from '../services/task-step-traversal.service';
import { accumulateStepUsage } from '../services/task-usage.helper';
import type { AgentVersionSnapshot, TaskUpdatePayload } from '../types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';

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
    @Optional() private readonly taskDependencyService?: TaskDependencyService,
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
      const output = await this.runExecution(task, usage, abortController.signal);

      await this.updateStatus(task, TaskStatus.COMPLETED, output);
      await this.repo.updateExecutionMetrics(task.id, {
        tokensIn: usage.tokensIn || null,
        tokensOut: usage.tokensOut || null,
        costUsd: usage.costUsd,
        durationMs: Date.now() - startedAt,
      });

      void this.taskLifecycleNotifier.notifyCompleted(task.id, task.agencyId ?? null);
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
  ): Promise<string> {
    if (task.type === TaskType.AGENT) return this.runAgentExecution(task, usage, abortSignal);
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const agency = await this.agencyService.queryAgencyById(task.agencyId);
    if (!agency) throw new Error(`Agency ${task.agencyId} not found`);

    const completedStepIds = new Set<string>();
    const stepExecutions = [...(task.stepExecutions ?? [])];
    let writeQueue = Promise.resolve<TaskEntity | null>(null);
    const persist = (input: Omit<TaskUpdatePayload, 'id'>): Promise<TaskEntity | null> => {
      const payload = this.snapshotTaskUpdatePayload(task.id, input);
      const next = writeQueue.catch(() => null).then(() => this.persistTaskUpdate(payload));
      writeQueue = next;
      return next;
    };

    const steps = this.stepPrep.prepareExecutableSteps(agency.steps ?? []);
    let rootSteps = this.stepPrep.rootExecutableSteps(steps);

    if (task.startStepId) {
      const startIndex = rootSteps.findIndex((s) => s.id === task.startStepId);
      if (startIndex > 0) {
        rootSteps = rootSteps.slice(startIndex);
      }
    }

    this.logger.info(
      `Agency execution prepared: ${JSON.stringify({
        taskId: task.id,
        agencyId: agency.id,
        rootStepCount: rootSteps.length,
        rootSteps: rootSteps.map((step) => ({ id: step.id, name: step.name, order: step.order })),
        startStepId: task.startStepId ?? null,
      })}`,
    );

    if (rootSteps.length === 0) {
      throw new Error(`Agency "${agency.name}" has no executable steps. Assign agents, sub-agencies, or parallel branches before running tasks.`);
    }

    await this.persistVersionSnapshot(task.id, agency.id, this.stepPrep.flattenSteps(rootSteps));

    const runtime: ExecutionRuntime = {
      task,
      usage,
      abortSignal,
      abortTask: () => this.abortRegistry.abort(task.id),
      completedStepIds,
      stepExecutions,
      attemptsByStep: this.stepPrep.initializeAttemptCounters(stepExecutions),
      persist,
      agencyStack: [agency.id],
      messageService: this.messageService,
    };

    const { output, bypasses, routedToChildTasks } = await this.taskStepTraversal.executeStepSequence(runtime, rootSteps, task.input);

    const completedExecutions = stepExecutions.filter((record) => record.status === 'completed');
    this.logger.info(
      `Agency execution finished: ${JSON.stringify({
        taskId: task.id,
        stepExecutionCount: stepExecutions.length,
        completedStepCount: completedExecutions.length,
        routedToChildTasks,
      })}`,
    );

    if (stepExecutions.length === 0 && !routedToChildTasks) {
      throw new Error(`Task ${task.id} completed without executing any agency steps.`);
    }

    if (!routedToChildTasks && completedExecutions.length > 0 && completedExecutions.every((record) => !record.output?.trim()) && !output.trim()) {
      throw new Error(`Task ${task.id} completed without generating any step output.`);
    }

    const finalOutput = this.qualityGateEvaluator.appendBypassSummary(output, bypasses);
    if (bypasses.length > 0) {
      this.qualityGateEvaluator.updateLastCompletedStepOutput(stepExecutions, finalOutput);
      await persist({ stepExecutions });
    }
    return finalOutput;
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
