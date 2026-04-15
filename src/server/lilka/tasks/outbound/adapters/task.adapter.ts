import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { TaskServiceContract } from '../../domain/contracts/task-service.contract';
import { TaskEntity } from '../../domain/entities/task.entity';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';
import { DeleteTaskUseCase } from '../../domain/use-cases/delete-task.use-case';
import { QueryTaskByIdUseCase } from '../../domain/use-cases/query-task-by-id.use-case';
import { QueryTasksUseCase } from '../../domain/use-cases/query-tasks.use-case';
import { QueryTasksByStatusUseCase } from '../../domain/use-cases/query-tasks-by-status.use-case';
import { UpdateTaskUseCase } from '../../domain/use-cases/update-task.use-case';

@Injectable()
export class TaskAdapter extends TaskServiceContract {
  constructor(
    private readonly queryTasksUseCase: QueryTasksUseCase,
    private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
    private readonly queryTasksByStatusUseCase: QueryTasksByStatusUseCase,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly updateTaskUseCase: UpdateTaskUseCase,
    private readonly deleteTaskUseCase: DeleteTaskUseCase,
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async findAll(): Promise<Result<TaskEntity[]>> {
    this.logger.info('Fetching all tasks via adapter');
    return ResultHelper.wrap(this.queryTasksUseCase.execute());
  }

  async findById(id: string): Promise<Result<TaskEntity>> {
    this.logger.info(`Fetching task ${id} via adapter`);
    const task = await this.queryTaskByIdUseCase.execute(id);
    if (!task) {
      return ResultHelper.fail(new Error(`Task ${id} not found`));
    }
    return ResultHelper.ok(task);
  }

  async findByStatus(status: string): Promise<Result<TaskEntity[]>> {
    this.logger.info(`Fetching tasks for status ${status} via adapter`);
    return ResultHelper.wrap(
      this.queryTasksByStatusUseCase.execute(status as TaskEntity['status']),
    );
  }

  async create(data: Partial<TaskEntity>): Promise<Result<TaskEntity>> {
    this.logger.info('Creating task via adapter');
    const created = await this.createTaskUseCase.execute(
      data as Parameters<typeof this.createTaskUseCase.execute>[0],
    );
    if (!created) {
      return ResultHelper.fail(new Error('Failed to create task'));
    }
    return ResultHelper.ok(created);
  }

  async update(id: string, data: Partial<TaskEntity>): Promise<Result<TaskEntity>> {
    this.logger.info(`Updating task ${id} via adapter`);
    const updated = await this.updateTaskUseCase.execute({ id, ...data } as Parameters<
      typeof this.updateTaskUseCase.execute
    >[0]);
    if (!updated) {
      return ResultHelper.fail(new Error(`Task not found: ${id}`));
    }
    return ResultHelper.ok(updated);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting task ${id} via adapter`);
    await this.deleteTaskUseCase.execute(id);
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
