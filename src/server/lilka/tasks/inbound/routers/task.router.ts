import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import {
  type CreateTaskInput,
  DeleteTaskResponseSchema,
  MutationCancelTaskInput,
  MutationCreateTaskInput,
  MutationCreateTasksInput,
  MutationDeleteTaskInput,
  MutationPostTaskCommentInput,
  MutationResolveHumanGateInput,
  MutationRetryTaskInput,
  MutationStartTaskInput,
  MutationUpdateTaskInput,
  QueryAgentUsageInput,
  QueryAgentUsageOutput,
  QueryAnalyticsDashboardInput,
  QueryAnalyticsDashboardOutput,
  QueryTaskByIdInput,
  QueryTaskCommentsInput,
  QueryTaskExecutionTimelineInput,
  QueryTaskFieldRangeInputSchema,
  QueryTasksByAgencyInput,
  QueryTasksByStatusInput,
  QueryTasksInput,
  type ResolveHumanGateMutationInput,
  SubscriptionAgencyTaskExecutionEventsInput,
  SubscriptionTaskExecutionEventsInput,
  TaskCommentPageResponseSchema,
  TaskCommentResponseSchema,
  TaskExecutionTimelineResponseSchema,
  TaskFieldRangeSchema,
  TaskListResponseSchema,
  TaskMetadataListResponseSchema,
  TaskMetadataResponseSchema,
  TaskResponseSchema,
  type UpdateTaskInput,
} from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { toTaskExecutionStreamEvent, toTaskExecutionTimelineResponse } from '@/server/lilka/tasks/inbound/mappers/task-execution-timeline.mapper';
import { cloudTaskToTaskResponse, toTaskListResponse, toTaskResponse } from '@/server/lilka/tasks/inbound/mappers/task-response.mapper';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskExecutionSubscribeGuardService } from '../../domain/services/task-execution-subscribe-guard.service';
import { TaskLiveEventService } from '../../domain/services/task-live-event.service';
import type { QueryTasksFilter } from '../../domain/types/task.types';
import { CancelTaskUseCase } from '../../domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';
import { CreateTasksUseCase } from '../../domain/use-cases/create-tasks.use-case';
import { DeleteTaskUseCase } from '../../domain/use-cases/delete-task.use-case';
import { ExecuteTaskUseCase } from '../../domain/use-cases/execute-task.use-case';
import { QueryAgentUsageUseCase } from '../../domain/use-cases/query-agent-usage.use-case';
import { QueryAnalyticsDashboardUseCase } from '../../domain/use-cases/query-analytics-dashboard.use-case';
import { QueryTaskByIdUseCase } from '../../domain/use-cases/query-task-by-id.use-case';
import { QueryTaskExecutionTimelineUseCase } from '../../domain/use-cases/query-task-execution-timeline.use-case';
import { QueryTasksUseCase } from '../../domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from '../../domain/use-cases/query-tasks-by-agency.use-case';
import { QueryTasksByStatusUseCase } from '../../domain/use-cases/query-tasks-by-status.use-case';
import { ResolveHumanGateUseCase } from '../../domain/use-cases/resolve-human-gate.use-case';
import { RetryTaskUseCase } from '../../domain/use-cases/retry-task.use-case';
import { UpdateTaskUseCase } from '../../domain/use-cases/update-task.use-case';

@Router()
export class TaskRouter {
  constructor(
    @InjectPinoLogger(TaskRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryTasksUseCase: QueryTasksUseCase,
    private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
    private readonly queryTaskExecutionTimelineUseCase: QueryTaskExecutionTimelineUseCase,
    private readonly queryTasksByAgencyUseCase: QueryTasksByAgencyUseCase,
    private readonly queryTasksByStatusUseCase: QueryTasksByStatusUseCase,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly createTasksUseCase: CreateTasksUseCase,
    private readonly updateTaskUseCase: UpdateTaskUseCase,
    private readonly deleteTaskUseCase: DeleteTaskUseCase,
    private readonly retryTaskUseCase: RetryTaskUseCase,
    private readonly cancelTaskUseCase: CancelTaskUseCase,
    private readonly resolveHumanGateUseCase: ResolveHumanGateUseCase,
    private readonly queryAgentUsageUseCase: QueryAgentUsageUseCase,
    private readonly queryAnalyticsDashboardUseCase: QueryAnalyticsDashboardUseCase,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly liveEvents: TaskLiveEventService,
    private readonly subscribeGuard: TaskExecutionSubscribeGuardService,
    private readonly taskComments: TaskCommentService,
  ) {}

  @Query({
    input: QueryTasksInput,
    output: TaskListResponseSchema,
  })
  async queryTasks(@Input() filter?: { type?: string; status?: string; agencyId?: string; projectId?: string }) {
    this.logger.debug(`input=${JSON.stringify(filter ?? {})}`);
    const tasks = await this.queryTasksUseCase.execute(filter as QueryTasksFilter);
    this.logger.debug(`completed count=${tasks.length}`);
    return toTaskListResponse(tasks);
  }

  @Query({ input: QueryTaskByIdInput, output: TaskMetadataResponseSchema.nullable() })
  async queryTaskByIdMetadata(@Input() data: { id: string }) {
    const task = await this.queryTaskByIdUseCase.metadata(data.id);
    return task
      ? {
          ...toTaskResponse(task),
          presentation: {
            detailAvailable: true as const,
            originalBytes: (task as { presentationOriginalBytes?: number }).presentationOriginalBytes ?? 0,
            taskId: task.id,
          },
        }
      : null;
  }
  @Query({ input: QueryTaskFieldRangeInputSchema, output: TaskFieldRangeSchema })
  async queryTaskFieldRange(@Input() data: { id: string; field: string; offset?: number; limitBytes?: number }) {
    return this.queryTaskByIdUseCase.fieldRange(data.id, data.field, data.offset, data.limitBytes);
  }

  @Query({
    input: QueryTaskByIdInput,
    output: TaskResponseSchema.nullable(),
  })
  async queryTaskById(@Input() data: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const task = await this.queryTaskByIdUseCase.execute(data.id);
    this.logger.debug(`completed found=${Boolean(task)}`);
    return task ? toTaskResponse(task) : null;
  }

  @Query({
    input: QueryTaskExecutionTimelineInput,
    output: TaskExecutionTimelineResponseSchema,
  })
  async queryTaskExecutionTimeline(@Input() data: { taskId: string; presentationOnly?: boolean }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const timeline = await this.queryTaskExecutionTimelineUseCase.execute(data.taskId, data.presentationOnly);
    this.logger.debug(`completed found=${Boolean(timeline)}`);
    return timeline ? toTaskExecutionTimelineResponse(timeline) : null;
  }

  @Query({
    input: QueryTaskCommentsInput,
    output: TaskCommentPageResponseSchema,
  })
  async queryTaskComments(
    @Input()
    data: { taskId: string; stepId?: string; attempt?: number; cursor?: string; limit?: number },
  ) {
    return this.taskComments.list(data);
  }

  @Mutation({
    input: MutationPostTaskCommentInput,
    output: TaskCommentResponseSchema,
  })
  async postTaskComment(
    @Input()
    data: {
      taskId: string;
      body: string;
      evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
    },
  ) {
    return this.taskComments.append({ ...data, authorType: 'user', authorName: 'Human' });
  }

  @Query({ input: QueryTasksByAgencyInput, output: TaskMetadataListResponseSchema })
  async queryTasksByAgencyMetadata(@Input() data: { agencyId: string; limit?: number }) {
    const rows = await this.queryTasksByAgencyUseCase.metadata(data.agencyId, data.limit);
    return rows.map(({ task, originalBytes }) => ({
      ...toTaskListResponse([task])[0],
      presentation: { detailAvailable: true as const, originalBytes, taskId: task.id },
    }));
  }

  @Query({
    input: QueryTasksByAgencyInput,
    output: TaskListResponseSchema,
  })
  async queryTasksByAgency(@Input() data: { agencyId: string; limit?: number }) {
    this.logger.info(`Querying tasks by agency ${data.agencyId} limit=${data.limit ?? 'none'}`);
    const tasks = await this.queryTasksByAgencyUseCase.execute(data.agencyId, data.limit);
    return toTaskListResponse(tasks);
  }

  @Query({
    input: QueryTasksByStatusInput,
    output: TaskListResponseSchema,
  })
  async queryTasksByStatus(
    @Input()
    data: { status: TaskStatus },
  ) {
    this.logger.info(`Querying tasks by status ${data.status}`);
    const tasks = await this.queryTasksByStatusUseCase.execute(data.status);
    return toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationCreateTaskInput,
    output: TaskResponseSchema.nullable(),
  })
  async createTask(@Input() data: CreateTaskInput) {
    this.logger.info(`Creating task of type ${data.type}`);
    const result = await this.createTaskUseCase.execute(data);
    if (result.cloudTask) return cloudTaskToTaskResponse(result.cloudTask);
    return result.task ? toTaskResponse(result.task) : null;
  }

  @Mutation({
    input: MutationCreateTasksInput,
    output: TaskListResponseSchema,
  })
  async createTasks(@Input() data: CreateTaskInput[]) {
    this.logger.info(`Creating ${data.length} tasks`);
    const tasks = await this.createTasksUseCase.execute(data);
    return toTaskListResponse(tasks);
  }

  @Mutation({
    input: MutationUpdateTaskInput,
    output: TaskResponseSchema,
  })
  async updateTask(@Input() data: UpdateTaskInput) {
    this.logger.info(`Updating task with id ${data.id}`);
    const task = await this.updateTaskUseCase.execute(data);
    return task ? toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationDeleteTaskInput,
    output: DeleteTaskResponseSchema,
  })
  async deleteTask(@Input() data: { id: string }) {
    this.logger.info(`Deleting task with id ${data.id}`);
    const task = await this.deleteTaskUseCase.execute(data.id);
    return task ? toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationRetryTaskInput,
    output: TaskResponseSchema.nullable(),
  })
  async retryTask(@Input() data: { id: string }) {
    this.logger.info(`Retrying task with id ${data.id}`);
    const task = await this.retryTaskUseCase.execute(data.id);
    return task ? toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationCancelTaskInput,
    output: TaskResponseSchema.nullable(),
  })
  async cancelTask(@Input() data: { id: string }) {
    this.logger.info(`Cancelling task with id ${data.id}`);
    const task = await this.cancelTaskUseCase.execute(data.id);
    return task ? toTaskResponse(task) : null;
  }

  @Mutation({
    input: MutationResolveHumanGateInput,
    output: TaskResponseSchema,
  })
  async resolveHumanGate(@Input() data: ResolveHumanGateMutationInput) {
    this.logger.info(`Resolving human gate for task ${data.taskId} -> ${data.targetStepId}`);
    const task = await this.resolveHumanGateUseCase.execute(data);
    return toTaskResponse(task);
  }

  @Mutation({
    input: MutationStartTaskInput,
    output: TaskResponseSchema.nullable(),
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
    return toTaskResponse(task);
  }

  @Query({
    input: QueryAgentUsageInput,
    output: QueryAgentUsageOutput,
  })
  async queryAgentUsage(@Input() data: { agentId: string; days?: number }) {
    this.logger.info(`Querying agent usage for agent ${data.agentId}`);
    return this.queryAgentUsageUseCase.execute(data.agentId, data.days ?? 7);
  }

  @Query({
    input: QueryAnalyticsDashboardInput,
    output: QueryAnalyticsDashboardOutput,
  })
  async queryAnalyticsDashboard(@Input() data: { days?: number }) {
    this.logger.info(`Querying analytics dashboard for ${data.days ?? 7} days`);
    return this.queryAnalyticsDashboardUseCase.execute(data.days ?? 7);
  }

  @Subscription({
    input: SubscriptionTaskExecutionEventsInput,
  })
  async *subscribeTaskExecutionEvents(
    @Input()
    data: { taskId: string; fromSequence?: number },
    @Options() options: ProcedureOptions,
  ) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const prepared = await this.subscribeGuard.prepare(data.taskId);
    for (const event of prepared.replay) {
      yield toTaskExecutionStreamEvent(event);
    }
    if (!prepared.continueLive) return;

    for await (const event of this.liveEvents.subscribe(data.taskId, options.signal, { fromSequence: data.fromSequence })) {
      yield toTaskExecutionStreamEvent(event);
    }
  }

  @Subscription({
    input: SubscriptionAgencyTaskExecutionEventsInput,
  })
  async *subscribeAgencyTaskExecutionEvents(@Input() data: { agencyId: string; fromSequence?: number }, @Options() options: ProcedureOptions) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const tasks = await this.queryTasksByAgencyUseCase.execute(data.agencyId);
    for (const task of tasks) {
      this.liveEvents.registerTaskAgency(task.id, data.agencyId);
      if (task.status !== TaskStatus.RUNNING) continue;
      const prepared = await this.subscribeGuard.prepare(task.id);
      for (const event of prepared.replay) {
        yield toTaskExecutionStreamEvent(event);
      }
    }

    for await (const event of this.liveEvents.subscribeAgency(data.agencyId, options.signal, { fromSequence: data.fromSequence })) {
      yield toTaskExecutionStreamEvent(event);
    }
  }
}
