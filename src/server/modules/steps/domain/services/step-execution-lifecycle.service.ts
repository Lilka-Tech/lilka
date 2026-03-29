import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { StepEntity } from '../entities/step.entity';
import { StepStartedEvent, StepCompletedEvent } from '../events/step-lifecycle.event';

@Injectable()
export class StepExecutionLifecycleService {
  constructor(
    private readonly executionService: ExecutionService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  publishStepStart(step: StepEntity, taskId?: string): void {
    if (!taskId) return;
    this.eventEmitter.emit('step.started', new StepStartedEvent(step.id, step.name, taskId));
  }

  publishStepDone(step: StepEntity, taskId: string | undefined, output: string): void {
    if (!taskId) return;

    this.eventEmitter.emit(
      'step.completed',
      new StepCompletedEvent(step.id, step.name, taskId, step.agency?.id, output),
    );
  }

  async persistStepExecution(
    step: StepEntity,
    input: string,
    output: string,
    taskId?: string,
  ): Promise<void> {
    await this.executionService.createExecution({
      type: 'step',
      stepId: step.id,
      input,
      output,
      taskId,
    });
  }
}
