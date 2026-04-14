import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { TaskServiceContract } from '../../domain/contracts/task-service.contract';
import { TaskEntity } from '../../domain/entities/task.entity';
import { TaskRepository } from '../../domain/repositories/task.repository';

@Injectable()
export class TaskAdapter extends TaskServiceContract {
  private readonly logger = new Logger(TaskAdapter.name);

  constructor(private readonly taskRepo: TaskRepository) {
    super();
  }

  async findAll(): Promise<Result<TaskEntity[]>> {
    this.logger.log('Fetching all tasks via adapter');
    return ResultHelper.wrap(this.taskRepo.findAll());
  }

  async findById(id: string): Promise<Result<TaskEntity>> {
    this.logger.log(`Fetching task ${id} via adapter`);
    const task = await this.taskRepo.findById(id);
    if (!task) {
      return ResultHelper.fail(new Error(`Task ${id} not found`));
    }
    return ResultHelper.ok(task);
  }

  async findByStatus(status: string): Promise<Result<TaskEntity[]>> {
    this.logger.log(`Fetching tasks for status ${status} via adapter`);
    return ResultHelper.wrap(this.taskRepo.findByStatus(status as TaskEntity['status']));
  }

  async create(data: Partial<TaskEntity>): Promise<Result<TaskEntity>> {
    this.logger.log('Creating task via adapter');
    const created = await this.taskRepo.create(data as Parameters<typeof this.taskRepo.create>[0]);
    if (!created) {
      return ResultHelper.fail(new Error('Failed to create task'));
    }
    return ResultHelper.ok(created);
  }

  async update(id: string, data: Partial<TaskEntity>): Promise<Result<TaskEntity>> {
    this.logger.log(`Updating task ${id} via adapter`);
    const updated = await this.taskRepo.update({ id, ...data } as Parameters<
      typeof this.taskRepo.update
    >[0]);
    if (!updated) {
      return ResultHelper.fail(new Error(`Task not found: ${id}`));
    }
    return ResultHelper.ok(updated);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting task ${id} via adapter`);
    await this.taskRepo.delete(id);
    return ResultHelper.ok(undefined);
  }

  async execute(_id: string): Promise<Result<void>> {
    // WTF: intentional no-op. The TaskServiceContract requires execute(), but
    // actual task execution lives in TaskExecutionService (scheduler-driven,
    // with retry/timeout orchestration). This adapter only exposes CRUD; callers
    // reaching execute() here mean they bypassed the execution service — we
    // succeed silently to avoid breaking the contract, but no work is performed.
    return ResultHelper.ok(undefined);
  }
}
