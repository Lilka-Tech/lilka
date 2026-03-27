import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskExecutionService {
  private readonly logger = new Logger(TaskExecutionService.name);

  constructor(
    private readonly repo: TaskRepository,
    private readonly agencyService: AgencyService,
    private readonly eventEmitter: EventEmitter2,
    private readonly stream: TaskStreamService,
  ) {}

  async execute(taskId: string) {
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') return;

    await this.updateStatus(task, 'running');

    try {
      await this.run(task);

      await this.updateStatus(task, 'completed');

      this.eventEmitter.emit('task.completed', {
        taskId: task.id,
        agencyId: task.agency.id,
      });
    } catch (err) {
      await this.updateStatus(task, 'failed');

      this.eventEmitter.emit('task.failed', {
        taskId: task.id,
        error: String(err),
      });

      this.logger.error(`Task ${task.id} failed`, err as Error);
    }
  }

  private async run(task: TaskEntity) {
    const stream = this.agencyService.executeAgency(
      { agencyId: task.agency.id, input: task.input },
      { taskId: task.id },
    );

    for await (const _ of stream) {
    }
  }

  async updateStatus(task: TaskEntity, status: TaskEntity['status']) {
    task.status = status;
    await this.repo.save(task);

    this.eventEmitter.emit('task.updated', task);
    this.stream.publish(task);
  }

  executeSafely(taskId: string) {
    this.execute(taskId).catch((err) => {
      this.logger.error(`Execution error for task ${taskId}`, err);
    });
  }

  runIndependent(tasks: TaskEntity[]) {
    tasks
      .filter((t) => !t.dependsOnTaskId)
      .forEach((t) => {
        this.executeSafely(t.id);
      });
  }

  async retryTask(taskId: string) {
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'failed') return null;

    // Simplification: retry re-runs the entire workflow from scratch.
    // A partial retry (from the failed step) would require tracking the
    // intermediate input at each step, which ExecutionEntity now stores
    // but adds orchestration complexity. Full retry is simpler and reliable.
    task.completedStepIds = [];
    task.status = 'pending';
    await this.repo.save(task);

    // Re-fetch with relations for proper serialization
    const updated = await this.repo.findById(taskId);
    if (updated) {
      this.stream.publish(updated);
      this.executeSafely(updated.id);
    }

    return updated;
  }
}
