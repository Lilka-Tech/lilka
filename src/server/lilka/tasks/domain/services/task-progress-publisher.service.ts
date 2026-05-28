import { Injectable } from '@nestjs/common';
import type { ExecutableAgencyStep, QualityGateResult } from '../../domain/use-cases/types';
import { TaskExecutionEventMapper } from './task-execution-event-mapper.service';
import { TaskLiveEventService } from './task-live-event.service';

@Injectable()
export class TaskProgressPublisher {
  constructor(
    private readonly liveEvents: TaskLiveEventService,
    private readonly mapper: TaskExecutionEventMapper,
  ) {}

  publishStepStart(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.liveEvents.publish(taskId, this.mapper.stepStarted(taskId, step, attempt));
  }

  publishStepDone(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.liveEvents.publish(taskId, this.mapper.stepCompleted(taskId, step, attempt));
  }

  publishStepFailed(taskId: string, step: ExecutableAgencyStep, attempt: number, error: unknown): void {
    this.liveEvents.publish(taskId, this.mapper.stepFailed(taskId, step, attempt, error));
  }

  publishQualityGateResult(taskId: string, step: ExecutableAgencyStep, result: QualityGateResult, attempt: number): void {
    this.liveEvents.publish(taskId, this.mapper.qualityGateResult(taskId, step, result, attempt));
  }
}
