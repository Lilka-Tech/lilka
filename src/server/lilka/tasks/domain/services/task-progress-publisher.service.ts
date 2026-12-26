import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { ExecutableAgencyStep, QualityGateResult } from '../../domain/use-cases/types';
import { TaskExecutionEventMapper } from './task-execution-event-mapper.service';
import { TaskLiveEventService } from './task-live-event.service';

@Injectable()
export class TaskProgressPublisher {
  constructor(
    private readonly liveEvents: TaskLiveEventService,
    private readonly mapper: TaskExecutionEventMapper,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
    @Optional()
    @InjectPinoLogger(TaskProgressPublisher.name)
    private readonly logger?: PinoLogger,
  ) {}

  async publishStepStart(taskId: string, step: ExecutableAgencyStep, attempt: number): Promise<void> {
    const event = this.mapper.stepStarted(taskId, step, attempt);
    await this.persistThenPublish(taskId, event.kind, event);
  }

  async publishStepDone(taskId: string, step: ExecutableAgencyStep, attempt: number): Promise<void> {
    const event = this.mapper.stepCompleted(taskId, step, attempt);
    await this.persistThenPublish(taskId, event.kind, event);
  }

  async publishStepFailed(taskId: string, step: ExecutableAgencyStep, attempt: number, error: unknown): Promise<void> {
    const event = this.mapper.stepFailed(taskId, step, attempt, error);
    await this.persistThenPublish(taskId, event.kind, event);
  }

  async publishStepWaitingHuman(taskId: string, step: ExecutableAgencyStep, attempt: number): Promise<void> {
    const event = this.mapper.stepWaitingHuman(taskId, step, attempt);
    await this.persistThenPublish(taskId, event.kind, event);
  }

  async publishQualityGateResult(taskId: string, step: ExecutableAgencyStep, result: QualityGateResult, attempt: number): Promise<void> {
    const event = this.mapper.qualityGateResult(taskId, step, result, attempt);
    await this.persistThenPublish(taskId, event.kind, event);
  }

  private async persistThenPublish(taskId: string, type: string, payload: Parameters<TaskLiveEventService['publish']>[1]): Promise<void> {
    try {
      await this.executionTraces?.appendTaskEvent(taskId, { type, source: 'step', payload });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.error(`Task progress persistence failed taskId="${taskId}" type="${type}": ${message}`);
      throw error;
    }
    this.liveEvents.publish(taskId, payload);
  }
}
