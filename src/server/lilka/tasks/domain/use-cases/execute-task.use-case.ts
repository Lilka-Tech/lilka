import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { AgencyContract } from '../contracts/agency.contract';
import { AgencyVersionQueryContract } from '../contracts/agency-version-query.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { QualityGateEvaluator } from '../services/quality-gate-evaluator.service';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskLiveEventService } from '../services/task-live-event.service';
import { TaskStepTraversalService } from '../services/task-step-traversal.service';
import type { AgentVersionSnapshot, TaskUpdatePayload } from '../types/task.types';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';

class TaskCancelledError extends Error {
  constructor() {
    super('Task cancelled by user');
    this.name = 'TaskCancelledError';
  }
}

@Injectable()
export class ExecuteTaskUseCase {
  constructor(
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
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== TaskStatus.PENDING) {
      this.logger.info(`completed`);
      return;
    }

    await this.updateStatus(task, TaskStatus.RUNNING);
    const abortController = this.abortRegistry.register(task.id);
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

      this.taskLifecycleNotifier.notifyCompleted(task.id, task.agencyId ?? null);
    } catch (err) {
      if (err instanceof TaskCancelledError) {
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          this.taskLifecycleNotifier.notifyUpdated(refreshed);
          this.liveEvents.publishTask(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
      } else {
        const errorMessage = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          await this.updateStatus(task, TaskStatus.FAILED);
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
      this.taskLifecycleNotifier.notifyUpdated(refreshed);
      this.liveEvents.publishTask(refreshed);
      if (status === TaskStatus.COMPLETED) {
        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.completed',
          type: 'done',
          taskId: task.id,
          status,
          output: output ?? refreshed.output ?? null,
        });
      } else if (status === TaskStatus.CANCELLED) {
        this.liveEvents.publish(task.id, {
          source: 'task',
          kind: 'task.cancelled',
          type: 'done',
          taskId: task.id,
          status,
          output: output ?? refreshed.output ?? null,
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
    const rootSteps = this.stepPrep.rootExecutableSteps(steps);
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

    const { output, bypasses } = await this.taskStepTraversal.executeStepSequence(runtime, rootSteps, task.input);

    const finalOutput = this.qualityGateEvaluator.appendBypassSummary(output, bypasses);
    if (bypasses.length > 0) {
      this.qualityGateEvaluator.updateLastCompletedStepOutput(stepExecutions, finalOutput);
      await persist({ stepExecutions });
    }
    return finalOutput;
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
      this.taskLifecycleNotifier.notifyUpdated(refreshed);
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
}
