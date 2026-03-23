import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  type CreateTaskInput,
  MutationCreateTasks,
  MutationDeleteTask,
  MutationUpdateTask,
  QueryTaskById,
  QueryTasks,
  QueryTasksByAgency,
  QueryTasksByStatus,
  SubscriptionTasksUpdated,
  type UpdateTaskInput,
} from '@/server/modules/tasks/inbound/dtos/task.dtos';
import { TaskRepository } from '../../domain/repositories/task.repository';
import { TaskExecutionService } from '../../domain/services/task-execution.service';
import { TaskStreamService } from '../../domain/services/task-stream.service';

@Router()
export class TasksRouter {
  constructor(
    private readonly repo: TaskRepository,
    private readonly execution: TaskExecutionService,
    private readonly stream: TaskStreamService,
  ) {}

  @Query({
    output: QueryTasks.output,
  })
  queryTasks() {
    return this.repo.findAll();
  }

  @Query({
    input: QueryTaskById.input,
    output: QueryTaskById.output,
  })
  queryTaskById(@Input() id: string) {
    return this.repo.findById(id);
  }

  @Query({
    input: QueryTasksByAgency.input,
    output: QueryTasksByAgency.output,
  })
  queryTasksByAgency(@Input() agencyId: string) {
    return this.repo.findByAgencyId(agencyId);
  }

  @Query({
    input: QueryTasksByStatus.input,
    output: QueryTasksByStatus.output,
  })
  queryTasksByStatus(
    @Input()
    status: 'pending' | 'running' | 'completed' | 'failed',
  ) {
    return this.repo.findByStatus(status);
  }

  @Mutation({
    input: MutationCreateTasks.input,
    output: MutationCreateTasks.output,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    const tasks = await this.repo.createMany(data);
    this.execution.runIndependent(tasks);
    return tasks;
  }

  @Mutation({
    input: MutationUpdateTask.input,
    output: MutationUpdateTask.output,
  })
  updateTask(@Input() data: UpdateTaskInput) {
    return this.repo.update(data);
  }

  @Mutation({
    input: MutationDeleteTask.input,
    output: MutationDeleteTask.output,
  })
  deleteTask(@Input() id: string) {
    return this.repo.delete(id);
  }

  @Subscription({
    input: SubscriptionTasksUpdated.input,
    output: SubscriptionTasksUpdated.output,
  })
  subscribeToTasks() {
    return this.stream.subscribe();
  }
}
