import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateTaskInput,
  MutationCreateTaskInput,
  MutationCreateTaskOutput,
  MutationCreateTasksInput,
  MutationCreateTasksOutput,
  MutationDeleteTaskInput,
  MutationDeleteTaskOutput,
  MutationRetryTaskInput,
  MutationRetryTaskOutput,
  MutationUpdateTaskInput,
  MutationUpdateTaskOutput,
  QueryTaskByIdInput,
  QueryTaskByIdOutput,
  QueryTasksByAgencyInput,
  QueryTasksByAgencyOutput,
  QueryTasksByStatusInput,
  QueryTasksByStatusOutput,
  QueryTasksInput,
  QueryTasksOutput,
  SubscriptionTaskProgressInput,
  SubscriptionTasksUpdatedInput,
  type UpdateTaskInput,
} from '@/server/lilka/tasks/domain/dtos/task.dto';
import { TaskRepository } from '../../domain/repositories/task.repository';
import { TaskExecutionService } from '../../domain/services/task-execution.service';
import { TaskStreamService } from '../../domain/services/task-stream.service';
import { TaskFormatter } from '../formatters/task.formatter';

@Router({ alias: 'tasksRouter' })
export class TasksRouter {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(TaskExecutionService) private readonly execution: TaskExecutionService,
    @Inject(TaskStreamService) private readonly stream: TaskStreamService,
    private readonly taskFormatter: TaskFormatter,
  ) {}

  @Query({
    input: QueryTasksInput,
    output: QueryTasksOutput,
  })
  async queryTasks(@Input() filter?: { type?: string; status?: string; agencyId?: string }) {
    const tasks = await this.repo.findAll(filter as any);
    return this.taskFormatter.toDtoList(tasks);
  }

  @Query({
    input: QueryTaskByIdInput,
    output: QueryTaskByIdOutput,
  })
  async queryTaskById(@Input() id: string) {
    const task = await this.repo.findById(id);
    return task ? this.taskFormatter.toDto(task) : null;
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: QueryTasksByAgencyOutput,
  })
  async queryTasksByAgency(@Input() agencyId: string) {
    const tasks = await this.repo.findByAgencyId(agencyId);
    return this.taskFormatter.toDtoList(tasks);
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: QueryTasksByStatusOutput,
  })
  async queryTasksByStatus(
    @Input()
    status: 'pending' | 'running' | 'completed' | 'failed',
  ) {
    const tasks = await this.repo.findByStatus(status);
    return this.taskFormatter.toDtoList(tasks);
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: MutationCreateTaskOutput,
  })
  async createTask(@Input() data: CreateTaskInput) {
    const task = await this.repo.create(data);
    return task ? this.taskFormatter.toDto(task) : null;
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: MutationCreateTasksOutput,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    const tasks = await this.repo.createMany(data);
    this.execution.runIndependent(tasks);
    return this.taskFormatter.toDtoList(tasks);
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: MutationUpdateTaskOutput,
  })
  async updateTask(@Input() data: UpdateTaskInput) {
    const task = await this.repo.update(data);
    return task ? this.taskFormatter.toDto(task) : null;
  }

  @Mutation({
    input: MutationDeleteTaskInput,
    output: MutationDeleteTaskOutput,
  })
  deleteTask(@Input() id: string) {
    return this.repo.delete(id);
  }

  @Mutation({
    input: MutationRetryTaskInput,
    output: MutationRetryTaskOutput,
  })
  async retryTask(@Input() id: string) {
    const task = await this.execution.retryTask(id);
    return task ? this.taskFormatter.toDto(task) : null;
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
