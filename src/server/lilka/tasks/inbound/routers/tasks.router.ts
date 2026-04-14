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

@Router({ alias: 'tasksRouter' })
export class TasksRouter {
  constructor(
    @Inject(TaskRepository) private readonly repo: TaskRepository,
    @Inject(TaskExecutionService) private readonly execution: TaskExecutionService,
    @Inject(TaskStreamService) private readonly stream: TaskStreamService,
  ) {}

  @Query({
    input: QueryTasksInput,
    output: QueryTasksOutput,
  })
  queryTasks(@Input() filter?: { type?: string; status?: string; agencyId?: string }) {
    return this.repo.findAll(filter as any);
  }

  @Query({
    input: QueryTaskByIdInput,
    output: QueryTaskByIdOutput,
  })
  queryTaskById(@Input() id: string) {
    return this.repo.findById(id);
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: QueryTasksByAgencyOutput,
  })
  queryTasksByAgency(@Input() agencyId: string) {
    return this.repo.findByAgencyId(agencyId);
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: QueryTasksByStatusOutput,
  })
  queryTasksByStatus(
    @Input()
    status: 'pending' | 'running' | 'completed' | 'failed',
  ) {
    return this.repo.findByStatus(status);
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: MutationCreateTaskOutput,
  })
  async createTask(@Input() data: CreateTaskInput) {
    return this.repo.create(data);
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: MutationCreateTasksOutput,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    const tasks = await this.repo.createMany(data);
    this.execution.runIndependent(tasks);
    return tasks;
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: MutationUpdateTaskOutput,
  })
  updateTask(@Input() data: UpdateTaskInput) {
    return this.repo.update(data);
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
  retryTask(@Input() id: string) {
    return this.execution.retryTask(id);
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
