import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateTaskInput,
  MutationCancelTaskInput,
  MutationCreateTaskInput,
  MutationCreateTasksInput,
  MutationDeleteTaskInput,
  MutationRetryTaskInput,
  MutationStartTaskInput,
  MutationUpdateTaskInput,
  QueryAgentUsageInput,
  QueryAgentUsageOutput,
  QueryTaskByIdInput,
  QueryTasksByAgencyInput,
  QueryTasksByStatusInput,
  QueryTasksInput,
  SubscriptionTaskProgressInput,
  SubscriptionTasksUpdatedInput,
  type UpdateTaskInput,
} from '@/server/lilka/tasks/domain/dtos/task.dto';
import { TaskResponseDto } from '@/server/lilka/tasks/inbound/response-dtos/task.response-dto';
import type { QueryTasksFilter } from '../../domain/dtos/task.dto';
import { TaskStreamService } from '../../domain/services/task-stream.service';
import { CancelTaskUseCase } from '../../domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from '../../domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from '../../domain/use-cases/delete-task.use-case';
import { ExecuteTaskUseCase } from '../../domain/use-cases/execute-task.use-case';
import { QueryAgentUsageUseCase } from '../../domain/use-cases/query-agent-usage.use-case';
import { QueryTaskByIdUseCase } from '../../domain/use-cases/query-task-by-id.use-case';
import { QueryTasksUseCase } from '../../domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from '../../domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from '../../domain/use-cases/query-tasks-by-status.use-case';
import { RetryTaskUseCase } from '../../domain/use-cases/retry-task.use-case';
import { UpdateTaskUseCase } from '../../domain/use-cases/update-task.use-case';
import { TaskFormatter } from '../formatters/task.formatter';

@Router({ alias: 'tasksRouter' })
export class TaskRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryTasksUseCase: QueryTasksUseCase,
    private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
    private readonly queryTasksByAgencyUseCase: QueryTasksByAgencyUseCase,
    private readonly queryTasksByStatusUseCase: QueryTasksByStatusUseCase,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly createTasksUseCase: CreateTasksUseCase,
    private readonly updateTaskUseCase: UpdateTaskUseCase,
    private readonly deleteTaskUseCase: DeleteTaskUseCase,
    private readonly retryTaskUseCase: RetryTaskUseCase,
    private readonly cancelTaskUseCase: CancelTaskUseCase,
    private readonly queryAgentUsageUseCase: QueryAgentUsageUseCase,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly stream: TaskStreamService,
    private readonly taskFormatter: TaskFormatter,
  ) {}

  @Query({
    input: QueryTasksInput,
    output: TaskResponseDto.QueryTasksOutput,
  })
  async queryTasks(@Input() filter?: { type?: string; status?: string; agencyId?: string }) {
    this.logger.info(`input=${JSON.stringify({ filter })}`);
    try {
      const tasks = await this.queryTasksUseCase.execute(filter as QueryTasksFilter);
      const result = this.taskFormatter.toTaskListResponse(tasks);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryTaskByIdInput,
    output: TaskResponseDto.QueryTaskByIdOutput,
  })
  async queryTaskById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.queryTaskByIdUseCase.execute(data.id);
      const result = task ? this.taskFormatter.toTaskResponse(task) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: TaskResponseDto.QueryTasksByAgencyOutput,
  })
  async queryTasksByAgency(@Input() data: { agencyId: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const tasks = await this.queryTasksByAgencyUseCase.execute(data.agencyId);
      const result = this.taskFormatter.toTaskListResponse(tasks);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: TaskResponseDto.QueryTasksByStatusOutput,
  })
  async queryTasksByStatus(
    @Input()
    data: { status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' },
  ) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const tasks = await this.queryTasksByStatusUseCase.execute(data.status);
      const result = this.taskFormatter.toTaskListResponse(tasks);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: TaskResponseDto.MutationCreateTaskOutput,
  })
  async createTask(@Input() data: CreateTaskInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.createTaskUseCase.execute(data);
      const result = task ? this.taskFormatter.toTaskResponse(task) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: TaskResponseDto.MutationCreateTasksOutput,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const tasks = await this.createTasksUseCase.execute(data);
      const result = this.taskFormatter.toTaskListResponse(tasks);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: TaskResponseDto.MutationUpdateTaskOutput,
  })
  async updateTask(@Input() data: UpdateTaskInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.updateTaskUseCase.execute(data);
      const result = task ? this.taskFormatter.toTaskResponse(task) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteTaskInput,
    output: TaskResponseDto.MutationDeleteTaskOutput,
  })
  async deleteTask(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.deleteTaskUseCase.execute(data.id);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationRetryTaskInput,
    output: TaskResponseDto.MutationRetryTaskOutput,
  })
  async retryTask(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.retryTaskUseCase.execute(data.id);
      const result = task ? this.taskFormatter.toTaskResponse(task) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCancelTaskInput,
    output: TaskResponseDto.MutationCancelTaskOutput,
  })
  async cancelTask(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.cancelTaskUseCase.execute(data.id);
      const result = task ? this.taskFormatter.toTaskResponse(task) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationStartTaskInput,
    output: TaskResponseDto.MutationStartTaskOutput,
  })
  async startTask(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const task = await this.queryTaskByIdUseCase.execute(data.id);
      if (!task) {
        this.logger.info(`completed`);
        return null;
      }
      if (task.status === 'pending') {
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      const result = this.taskFormatter.toTaskResponse(task);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryAgentUsageInput,
    output: QueryAgentUsageOutput,
  })
  async queryAgentUsage(@Input() data: { agentId: string; days?: number }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.queryAgentUsageUseCase.execute(data.agentId, data.days ?? 7);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription({
    input: SubscriptionTasksUpdatedInput,
    output: TaskResponseDto.TaskResponse,
  })
  async *subscribeToTasks(@Input() input: { agencyId?: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    for await (const task of this.stream.subscribe(input)) {
      yield this.taskFormatter.toTaskResponse(task);
    }
  }

  @Subscription({
    input: SubscriptionTaskProgressInput,
    output: TaskResponseDto.TaskProgressResponse,
  })
  subscribeToTaskProgress(
    @Input()
    data: { taskId: string },
  ) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    return this.stream.subscribeToProgress(data.taskId);
  }
}
