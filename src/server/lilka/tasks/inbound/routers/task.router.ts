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
  type UpdateTaskInput,
} from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { TaskResponseDto } from '@/server/lilka/tasks/inbound/response-dtos/task.response-dto';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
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
    this.logger.info(`Querying tasks with filter ${JSON.stringify(filter ?? {})}`);
    const tasks = await this.queryTasksUseCase.execute(filter as QueryTasksFilter);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Query({
    input: QueryTaskByIdInput,
    output: TaskResponseDto.QueryTaskByIdOutput,
  })
  async queryTaskById(@Input() data: { id: string }) {
    this.logger.info(`Querying task with id ${data.id}`);
    const task = await this.queryTaskByIdUseCase.execute(data.id);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: TaskResponseDto.QueryTasksByAgencyOutput,
  })
  async queryTasksByAgency(@Input() data: { agencyId: string }) {
    this.logger.info(`Querying tasks by agency ${data.agencyId}`);
    const tasks = await this.queryTasksByAgencyUseCase.execute(data.agencyId);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: TaskResponseDto.QueryTasksByStatusOutput,
  })
  async queryTasksByStatus(
    @Input()
    data: { status: TaskStatus },
  ) {
    this.logger.info(`Querying tasks by status ${data.status}`);
    const tasks = await this.queryTasksByStatusUseCase.execute(data.status);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: TaskResponseDto.MutationCreateTaskOutput,
  })
  async createTask(@Input() data: CreateTaskInput) {
    this.logger.info(`Creating task of type ${data.type}`);
    const task = await this.createTaskUseCase.execute(data);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: TaskResponseDto.MutationCreateTasksOutput,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    this.logger.info(`Creating ${data.length} tasks`);
    const tasks = await this.createTasksUseCase.execute(data);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: TaskResponseDto.MutationUpdateTaskOutput,
  })
  async updateTask(@Input() data: UpdateTaskInput) {
    this.logger.info(`Updating task with id ${data.id}`);
    const task = await this.updateTaskUseCase.execute(data);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationDeleteTaskInput,
    output: TaskResponseDto.MutationDeleteTaskOutput,
  })
  async deleteTask(@Input() data: { id: string }) {
    this.logger.info(`Deleting task with id ${data.id}`);
    return this.deleteTaskUseCase.execute(data.id);
  }

  @Mutation({
    input: MutationRetryTaskInput,
    output: TaskResponseDto.MutationRetryTaskOutput,
  })
  async retryTask(@Input() data: { id: string }) {
    this.logger.info(`Retrying task with id ${data.id}`);
    const task = await this.retryTaskUseCase.execute(data.id);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationCancelTaskInput,
    output: TaskResponseDto.MutationCancelTaskOutput,
  })
  async cancelTask(@Input() data: { id: string }) {
    this.logger.info(`Cancelling task with id ${data.id}`);
    const task = await this.cancelTaskUseCase.execute(data.id);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationStartTaskInput,
    output: TaskResponseDto.MutationStartTaskOutput,
  })
  async startTask(@Input() data: { id: string }) {
    this.logger.info(`Starting task with id ${data.id}`);
    const task = await this.queryTaskByIdUseCase.execute(data.id);
    if (!task) return null;
    if (task.status === TaskStatus.PENDING) {
      this.executeTaskUseCase.execute(task.id).catch((err) => {
        const stack = err instanceof Error ? err.stack || err.message : String(err);
        this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
      });
    }
    return this.taskFormatter.toTaskResponse(task);
  }

  @Query({
    input: QueryAgentUsageInput,
    output: QueryAgentUsageOutput,
  })
  async queryAgentUsage(@Input() data: { agentId: string; days?: number }) {
    this.logger.info(`Querying agent usage for agent ${data.agentId}`);
    return this.queryAgentUsageUseCase.execute(data.agentId, data.days ?? 7);
  }

  @Subscription({
    input: SubscriptionTaskProgressInput,
  })
  subscribeToTaskProgress(
    @Input()
    data: { taskId: string },
  ) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    return this.stream.subscribeToProgress(data.taskId);
  }
}
