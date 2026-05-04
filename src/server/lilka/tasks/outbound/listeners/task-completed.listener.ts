import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { TaskDependencyService } from '../../domain/services/task-dependency.service';

/**
 * Bridges the `task.completed` domain event to the framework-agnostic
 * {@link TaskDependencyService}. The `@OnEvent` binding lives here in the
 * outbound layer so the domain service stays free of `@nestjs/event-emitter`
 * coupling, per the hexagonal architecture spec.
 */
@Injectable()
export class TaskCompletedListener {
  constructor(private readonly taskDependencyService: TaskDependencyService) {}

  @OnEvent('task.completed')
  async handle(): Promise<void> {
    await this.taskDependencyService.tryRunPending();
  }

  @OnEvent('task.updated')
  async handleUpdated(): Promise<void> {
    await this.taskDependencyService.tryRunPending();
  }
}
