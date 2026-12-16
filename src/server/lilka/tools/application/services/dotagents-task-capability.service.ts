import { Injectable, Optional } from '@nestjs/common';
import type { TaskCommentEvidence } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { WorkspaceToolsMappers } from '../../outbound/tools/workspace-mappers';

type ToolScope = { projectId: string | null; agentId?: string | null; conversationId?: string | null; taskId?: string | null };

const TERMINAL = new Set<string>(['completed', 'failed', 'cancelled']);

function taskDetail(task: TaskEntity) {
  return {
    id: task.id,
    type: task.type,
    status: task.status,
    agencyId: task.agencyId ?? null,
    projectId: task.projectId ?? null,
    agentId: task.agentId ?? null,
    context: task.context ?? null,
    input: task.input ?? null,
    output: task.output ?? null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

/** `tasks` capability: task history, execution and collaboration comments. */
@Injectable()
export class DotAgentsTaskCapabilityService {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly createTask: CreateTaskUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    @Optional() private readonly taskComments?: TaskCommentService,
  ) {}

  build(scope?: { projectId?: string | null }): Record<string, unknown> {
    const activeProjectId = scope?.projectId ?? null;
    return {
      list: () => this.list(activeProjectId),
      get: (id: string) => this.get(id, activeProjectId),
      create: (input: Record<string, unknown>, callScope: ToolScope) => this.create(input, callScope),
      listByAgency: (agencyId: string) => this.listByAgency(agencyId, activeProjectId),
      listByStatus: (status: string) => this.listByStatus(status, activeProjectId),
      waitForTask: (taskId: string, timeoutSeconds?: number, pollIntervalSeconds?: number) =>
        this.waitForTask(taskId, timeoutSeconds, pollIntervalSeconds, activeProjectId),
      listComments: (input: Record<string, unknown>, projectId: string | null) => this.listComments(input, projectId),
      postComments: (input: Record<string, unknown>, projectId: string | null, agentId: string | null) => this.postComments(input, projectId, agentId),
    };
  }

  private async list(activeProjectId: string | null) {
    const tasks = await this.taskRepository.findAll();
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async get(id: string, activeProjectId: string | null) {
    const task = await this.taskRepository.findById(id);
    if (!task || (activeProjectId && task.projectId !== activeProjectId)) {
      return { error: `Task ${id} not found` };
    }
    return taskDetail(task);
  }

  private async create(input: Record<string, unknown>, scope: ToolScope) {
    const result = await this.createTask.execute({
      type: String(input.type) as never,
      agencyId: typeof input.agencyId === 'string' ? input.agencyId : undefined,
      commandId: typeof input.commandId === 'string' ? input.commandId : undefined,
      agentId: (typeof input.agentId === 'string' ? input.agentId : undefined) ?? scope.agentId ?? undefined,
      input: typeof input.input === 'string' ? input.input : undefined,
      spawnedByTaskId: scope.taskId ?? (typeof input.spawnedByTaskId === 'string' ? input.spawnedByTaskId : undefined),
      conversationId: scope.conversationId ?? (typeof input.conversationId === 'string' ? input.conversationId : undefined),
      projectId: scope.projectId ?? (typeof input.projectId === 'string' ? input.projectId : undefined),
      workspaceStrategy: input.workspaceStrategy as never,
      ...(scope.agentId ? { context: { originAgentId: scope.agentId } } : {}),
      autoStart: true,
      executionVenue: 'local',
    });
    const task = result.task;
    return {
      success: true,
      entity: 'task',
      action: 'created',
      id: task?.id ?? result.cloudTask?.id,
      navigateTo: { panel: 'TASKS_DASHBOARD' },
      status: task?.status ?? result.cloudTask?.status,
      spawnedByTaskId: task?.spawnedByTaskId ?? null,
    };
  }

  private async listByAgency(agencyId: string, activeProjectId: string | null) {
    const tasks = await this.taskRepository.findByAgencyId(agencyId);
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async listByStatus(status: string, activeProjectId: string | null) {
    const tasks = await this.taskRepository.findByStatus(status as TaskEntity['status']);
    const visible = activeProjectId ? tasks.filter((task) => task.projectId === activeProjectId) : tasks;
    return visible.map((task) => this.workspaceMappers.mapTaskSummary(task));
  }

  private async waitForTask(taskId: string, timeoutSeconds = 120, pollIntervalSeconds = 2, activeProjectId: string | null = null) {
    const timeoutMs = Math.max(1, Math.min(Math.floor(timeoutSeconds), 600)) * 1000;
    const pollMs = Math.max(1, Math.floor(pollIntervalSeconds)) * 1000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      const task = await this.taskRepository.findById(taskId);
      if (!task || (activeProjectId && task.projectId !== activeProjectId)) {
        return { success: false, error: `Task ${taskId} not found`, code: 'WAIT_FOR_TASK_NOT_FOUND' };
      }
      if (TERMINAL.has(task.status)) return { success: true, entity: 'task', action: 'finished', ...taskDetail(task), timedOut: false };
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, remaining)));
    }
    const task = await this.taskRepository.findById(taskId);
    if (!task || (activeProjectId && task.projectId !== activeProjectId)) {
      return { success: false, error: `Task ${taskId} not found`, code: 'WAIT_FOR_TASK_NOT_FOUND' };
    }
    if (TERMINAL.has(task.status)) return { success: true, entity: 'task', action: 'finished', ...taskDetail(task), timedOut: false };
    return { success: true, entity: 'task', action: 'timed_out', ...taskDetail(task), timedOut: true };
  }

  private async requireProjectTask(taskId: string, projectId: string | null): Promise<TaskEntity> {
    if (!projectId) throw new Error('Task access requires an active project');
    const task = await this.taskRepository.findById(taskId);
    if (!task || task.projectId !== projectId) throw new Error(`Task ${taskId} was not found in the active project`);
    return task;
  }

  private async listComments(input: Record<string, unknown>, projectId: string | null) {
    const task = await this.requireProjectTask(String(input.taskId ?? ''), projectId);
    if (!this.taskComments) throw new Error('Task comments are unavailable');
    const page = await this.taskComments.list({
      taskId: task.id,
      stepId: typeof input.stepId === 'string' ? input.stepId : undefined,
      attempt: typeof input.attempt === 'number' ? input.attempt : undefined,
      cursor: typeof input.cursor === 'string' ? input.cursor : undefined,
      limit: typeof input.limit === 'number' ? input.limit : undefined,
    });
    return {
      success: true,
      entity: 'task_comments',
      action: 'listed',
      id: task.id,
      comments: page.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        authorType: comment.authorType,
        authorId: comment.authorId ?? null,
        authorName: comment.authorName ?? null,
        stepId: comment.stepId ?? null,
        attempt: comment.attempt ?? null,
        evidence: comment.evidence ?? [],
        createdAt: comment.createdAt,
      })),
      nextCursor: page.nextCursor,
    };
  }

  private async postComments(input: Record<string, unknown>, projectId: string | null, agentId: string | null) {
    const task = await this.requireProjectTask(String(input.taskId ?? ''), projectId);
    if (!this.taskComments) throw new Error('Task comments are unavailable');
    const comment = await this.taskComments.append({
      taskId: task.id,
      body: String(input.body ?? ''),
      evidence: (input.evidence as TaskCommentEvidence[] | undefined) ?? null,
      authorType: 'agent',
      authorId: agentId ?? null,
      externalAgent: true,
    });
    return {
      success: true,
      entity: 'task_comment',
      action: 'posted',
      id: comment.id,
      taskId: task.id,
      createdAt: comment.createdAt,
      authorId: comment.authorId,
    };
  }
}
