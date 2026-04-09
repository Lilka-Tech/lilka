import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { StepStartedEvent, StepCompletedEvent } from '@/server/modules/lilka/steps/domain/events/step-lifecycle.event';
import { TaskStreamService } from '../services/task-stream.service';

@Injectable()
export class StepLifecycleListener {
  constructor(private readonly taskStream: TaskStreamService) {}

  @OnEvent('step.started')
  onStepStarted(event: StepStartedEvent): void {
    this.taskStream.publishChunk({
      taskId: event.taskId,
      type: 'step-start',
      stepId: event.stepId,
      stepName: event.stepName,
    });
  }

  @OnEvent('step.completed')
  onStepCompleted(event: StepCompletedEvent): void {
    this.taskStream.publishChunk({
      taskId: event.taskId,
      type: 'step-done',
      stepId: event.stepId,
      stepName: event.stepName,
    });
  }
}
