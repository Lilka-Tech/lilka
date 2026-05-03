import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ExecutableAgencyStep, ExecutionRuntime } from './types';
import { AgencyContract } from '../contracts/agency.contract';
import { AgencyVersionQueryContract } from '../contracts/agency-version-query.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { MessageContract } from '../contracts/message.contract';
import type { AgentVersionSnapshot, TaskProgressChunk, TaskUpdatePayload } from '../dtos/task.dto';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskAbortRegistryService } from '../services/task-abort-registry.service';
import { TaskStreamService } from '../services/task-stream.service';
import { TaskProgressSerializerContract } from '../contracts/task-progress-serializer.contract';
import { QualityGateEvaluator } from '../services/quality-gate-evaluator.service';
import { StepPreparationService } from '../services/step-preparation.service';
import { StepRunner } from '../services/step-runner.service';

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
    private readonly eventPublisher: EventPublisherContract,
    private readonly abortRegistry: TaskAbortRegistryService,
    private readonly stream: TaskStreamService,
    private readonly taskProgressSerializer: TaskProgressSerializerContract,
    private readonly agencyVersionQuery?: AgencyVersionQueryContract,
    private readonly qualityGateEvaluator?: QualityGateEvaluator,
    private readonly stepPrep?: StepPreparationService,
    private readonly stepRunner?: StepRunner,
  ) {}

  async execute(taskId: string): Promise<void> {
    this.logger.info(`input=taskId="${taskId}"`);
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') {
      this.logger.info(`completed`);
      return;
    }

    await this.updateStatus(task, 'running');
    const abortController = this.abortRegistry.register(task.id);
    const startedAt = Date.now();
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null as number | null };
    let terminalChunk: TaskProgressChunk = { taskId: task.id, type: 'done' };

    try {
      const output = await this.runExecution(task, usage, abortController.signal);

      await this.updateStatus(task, 'completed', output);
      await this.repo.updateExecutionMetrics(task.id, {
        tokensIn: usage.tokensIn || null,
        tokensOut: usage.tokensOut || null,
        costUsd: usage.costUsd,
        durationMs: Date.now() - startedAt,
      });

      this.eventPublisher.publish('task.completed', {
        taskId: task.id,
        agencyId: task.agencyId,
      });
    } catch (err) {
      if (err instanceof TaskCancelledError) {
        const refreshed = await this.repo.findById(task.id);
        if (refreshed) {
          this.eventPublisher.publish('task.updated', refreshed);
          this.stream.publish(refreshed);
        }
        this.logger.info(`Task ${task.id} cancelled`);
        terminalChunk = { taskId: task.id, type: 'done' };
      } else {
        const errorMessage = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Task ${task.id} failed: ${errorMessage}`);

        try {
          await this.updateStatus(task, 'failed');
        } catch (updateErr) {
          this.logger.error(`Failed to update task ${task.id} status to failed: ${updateErr}`);
        }

        this.eventPublisher.publish('task.failed', {
          taskId: task.id,
          error: String(err),
        });
        terminalChunk = {
          taskId: task.id,
          type: 'error',
          text: err instanceof Error ? err.message : String(err),
        };
      }
    } finally {
      this.stream.publishChunk(terminalChunk);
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
      this.eventPublisher.publish('task.updated', refreshed);
      this.stream.publish(refreshed);
    }
    this.logger.info(`completed`);
  }

  private async runExecution(
    task: TaskEntity,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!task.agencyId) throw new Error(`Task ${task.id} has no agencyId`);

    const [agency, agencyErr] = await this.agencyService.queryAgencyById(task.agencyId);
    if (agencyErr || !agency) throw new Error(`Agency ${task.agencyId} not found`);

    const completedStepIds = new Set<string>();
    const stepExecutions = [...(task.stepExecutions ?? [])];
    let writeQueue = Promise.resolve<TaskEntity | null>(null);
    const persist = (input: Omit<TaskUpdatePayload, 'id'>): Promise<TaskEntity | null> => {
      const payload = this.snapshotTaskUpdatePayload(task.id, input);
      const next = writeQueue.catch(() => null).then(() => this.persistTaskUpdate(payload));
      writeQueue = next;
      return next;
    };

    const steps = this.stepPrep!.prepareExecutableSteps(agency.steps ?? []);
    const rootSteps = this.stepPrep!.rootExecutableSteps(steps);
    await this.persistVersionSnapshot(task.id, agency.id, this.stepPrep!.flattenSteps(rootSteps));

    const runtime: ExecutionRuntime = {
      task,
      usage,
      abortSignal,
      abortTask: () => this.abortRegistry.abort(task.id),
      completedStepIds,
      stepExecutions,
      attemptsByStep: this.stepPrep!.initializeAttemptCounters(stepExecutions),
      persist,
      agencyStack: [agency.id],
    };

    const { output, bypasses } = await this.stepRunner!.executeStepSequence(runtime, rootSteps, task.input, task.input);

    const finalOutput = this.qualityGateEvaluator!.appendBypassSummary(output, bypasses);
    if (bypasses.length > 0) {
      this.qualityGateEvaluator!.updateLastCompletedStepOutput(stepExecutions, finalOutput);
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
      this.eventPublisher.publish('task.updated', refreshed);
      this.stream.publish(refreshed);
    }
    return refreshed;
  }

  private async persistVersionSnapshot(taskId: string, agencyId: string, steps: ExecutableAgencyStep[]): Promise<void> {
    const versions = this.agencyVersionQuery ? await this.agencyVersionQuery.queryByAgency(agencyId) : [];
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
