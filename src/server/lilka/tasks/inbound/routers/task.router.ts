import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateTaskInput,
  MutationCreateTaskInput,
  MutationCreateTasksInput,
  MutationDeleteTaskInput,
  MutationRetryTaskInput,
  MutationUpdateTaskInput,
  QueryTaskByIdInput,
  QueryTasksByAgencyInput,
  QueryTasksByStatusInput,
  QueryTasksInput,
  SubscriptionTaskProgressInput,
  SubscriptionTasksUpdatedInput,
  type UpdateTaskInput,
} from '@/server/lilka/tasks/domain/dtos/task.dto';
import { TaskResponseDto } from '@/server/lilka/tasks/inbound/response-dtos/task.response-dto';
import { TaskStreamService } from '../../domain/services/task-stream.service';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from '../../domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from '../../domain/use-cases/delete-task.use-case';
import { QueryTaskByIdUseCase } from '../../domain/use-cases/query-task-by-id.use-case';
import { QueryTasksUseCase } from '../../domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from '../../domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from '../../domain/use-cases/query-tasks-by-status.use-case';
import { RetryTaskUseCase } from '../../domain/use-cases/retry-task.use-case';
import { UpdateTaskUseCase } from '../../domain/use-cases/update-task.use-case';
import { TaskFormatter } from '../formatters/task.formatter';

@Router({ alias: 'tasksRouter' })
export class TasksRouter {
  constructor(
    private readonly queryTasksUseCase: QueryTasksUseCase,
    private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
    private readonly queryTasksByAgencyUseCase: QueryTasksByAgencyUseCase,
    private readonly queryTasksByStatusUseCase: QueryTasksByStatusUseCase,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly createTasksUseCase: CreateTasksUseCase,
    private readonly updateTaskUseCase: UpdateTaskUseCase,
    private readonly deleteTaskUseCase: DeleteTaskUseCase,
    private readonly retryTaskUseCase: RetryTaskUseCase,
    private readonly stream: TaskStreamService,
    private readonly taskFormatter: TaskFormatter,
  ) {}

  @Query({
    input: QueryTasksInput,
    output: TaskResponseDto.QueryTasksOutput,
  })
  async queryTasks(@Input() filter?: { type?: string; status?: string; agencyId?: string }) {
    const tasks = await this.queryTasksUseCase.execute(filter as any);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Query({
    input: QueryTaskByIdInput,
    output: TaskResponseDto.QueryTaskByIdOutput,
  })
  async queryTaskById(@Input() id: string) {
    const task = await this.queryTaskByIdUseCase.execute(id);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: TaskResponseDto.QueryTasksByAgencyOutput,
  })
  async queryTasksByAgency(@Input() agencyId: string) {
    const tasks = await this.queryTasksByAgencyUseCase.execute(agencyId);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: TaskResponseDto.QueryTasksByStatusOutput,
  })
  async queryTasksByStatus(
    @Input()
    status: 'pending' | 'running' | 'completed' | 'failed',
  ) {
    const tasks = await this.queryTasksByStatusUseCase.execute(status);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: TaskResponseDto.MutationCreateTaskOutput,
  })
  async createTask(@Input() data: CreateTaskInput) {
    const task = await this.createTaskUseCase.execute(data);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: TaskResponseDto.MutationCreateTasksOutput,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    const tasks = await this.createTasksUseCase.execute(data);
    return this.taskFormatter.toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: TaskResponseDto.MutationUpdateTaskOutput,
  })
  async updateTask(@Input() data: UpdateTaskInput) {
    const task = await this.updateTaskUseCase.execute(data);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationDeleteTaskInput,
    output: TaskResponseDto.MutationDeleteTaskOutput,
  })
  deleteTask(@Input() id: string) {
    return this.deleteTaskUseCase.execute(id);
  }

  @Mutation({
    input: MutationRetryTaskInput,
    output: TaskResponseDto.MutationRetryTaskOutput,
  })
  async retryTask(@Input() id: string) {
    const task = await this.retryTaskUseCase.execute(id);
    return task ? this.taskFormatter.toTaskResponse(task) : null;
  }

  @Subscription({
    input: SubscriptionTasksUpdatedInput,
  })
  subscribeToTasks() {
    return this.stream.subscribe();
  }

  @Subscription({
    input: SubscriptionTaskProgressInput,
  })
  subscribeToTaskProgress(
    @Input()
    taskId: string,
  ) {
    return this.stream.subscribeToProgress(taskId);
  }
}
