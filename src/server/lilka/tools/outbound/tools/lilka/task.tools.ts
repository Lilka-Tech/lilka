import { Injectable, Optional } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskCommentEvidence } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { WorkspaceStrategy } from '@/server/lilka/tasks/domain/enums/workspace-strategy.enum';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import type { TaskType } from '@/server/lilka/tasks/domain/types/task.types';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const TASK_WORKSPACE_TOOL_NAMES = [
  'list_tasks',
  'get_task',
  'create_task',
  'list_tasks_by_agency',
  'list_tasks_by_status',
  'wait_for_task',
  'list_task_comments',
  'post_task_comments',
] as const;

@Injectable()
export class TaskTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly taskRepository: TaskRepository,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    @InjectPinoLogger(TaskTools.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly taskComments?: TaskCommentService,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_tasks',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve a historical list of all tasks (agency executions) in the workspace. ' +
          'Returns a summary including ID, type, current status, and timestamps. ' +
          'Tasks represent the lifecycle of a single workflow execution.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const tasks = await this.taskRepository.findAll();
          return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
        },
      },
      {
        name: 'get_task',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Inspect the detailed state and logs of a specific task. ' +
          'Returns the full execution context including the original input, the final output (if completed), current status, and any error messages. ' +
          'Use this to inspect progress after create_task starts execution.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier (UUID) of the task.' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const task = await this.taskRepository.findById(id);
          if (!task) return { error: `Task ${id} not found` };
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
        },
      },
      {
        name: 'create_task',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a task and start its execution asynchronously. Tasks with an unmet dependency remain pending until that dependency is satisfied. ' +
          'A task can represent an agency workflow, a parameterized command, or a raw interaction. ' +
          'Command tasks require a project-owned agent and use the current command template when execution starts; deleting the command before execution makes it fail.',
        parametersSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['raw', 'agency', 'command'],
              description: 'The execution mode: "agency" for full workflows, "command" for agent shortcuts.',
            },
            agencyId: { type: 'string', description: 'The unique ID of the agency to execute (required for type="agency").' },
            commandId: { type: 'string', description: 'The unique ID of the command to execute (required for type="command").' },
            agentId: { type: 'string', description: 'Project-owned agent that executes the command (required for type="command").' },
            input: { type: 'string', description: 'The initial prompt or data payload for the task.' },
            spawnedByTaskId: {
              type: 'string',
              description: 'Optional parent task ID when this task was spawned during another task execution. Usually injected automatically.',
            },
            conversationId: {
              type: 'string',
              description: 'Owning conversation id. Injected automatically when the task is created from chat.',
            },
            workspaceStrategy: {
              type: 'string',
              enum: ['new', 'inherit', 'fork'],
              description: 'Workspace lineage behavior. Defaults to inherit for a child task and new otherwise; use fork for parallel descendants.',
            },
          },
          required: ['type'],
        },
        execute: async ({
          type,
          agencyId,
          commandId,
          agentId,
          input,
          spawnedByTaskId,
          conversationId,
          projectId,
          workspaceStrategy,
          __activeProjectId,
          __activeAgentId,
          __activeConversationId,
          __activeTaskId,
        }: {
          type: string;
          agencyId?: string;
          commandId?: string;
          agentId?: string;
          input?: string;
          spawnedByTaskId?: string;
          conversationId?: string;
          projectId?: string;
          __activeProjectId?: string;
          __activeAgentId?: string;
          __activeConversationId?: string;
          __activeTaskId?: string;
          workspaceStrategy?: WorkspaceStrategy;
        }) => {
          const result = await this.createTaskUseCase.execute({
            type: type as TaskType,
            agencyId,
            commandId,
            agentId: agentId ?? __activeAgentId,
            input,
            spawnedByTaskId: __activeTaskId ?? spawnedByTaskId,
            conversationId: __activeConversationId ?? conversationId,
            projectId: __activeProjectId ?? projectId,
            workspaceStrategy,
            ...(__activeAgentId ? { context: { originAgentId: __activeAgentId } } : {}),
            autoStart: true,
            executionVenue: 'local',
          });
          const task = result.task;
          return WorkspaceToolResultHelper.build('task', 'created', {
            id: task?.id ?? result.cloudTask?.id,
            navigateTo: { panel: 'TASKS_DASHBOARD' },
            extra: { status: task?.status ?? result.cloudTask?.status, spawnedByTaskId: task?.spawnedByTaskId ?? null },
          });
        },
      },
      {
        name: 'list_tasks_by_agency',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Filter the task history to show only executions associated with a specific agency.',
        parametersSchema: {
          type: 'object',
          properties: { agencyId: { type: 'string', description: 'The unique ID of the agency.' } },
          required: ['agencyId'],
        },
        execute: async ({ agencyId }: { agencyId: string }) => {
          const tasks = await this.taskRepository.findByAgencyId(agencyId);
          return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
        },
      },
      {
        name: 'list_tasks_by_status',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Filter the task history by their current execution state (pending, running, completed, failed, cancelled).',
        parametersSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['pending', 'running', 'completed', 'failed', 'cancelled'],
              description: 'The target status filter.',
            },
          },
          required: ['status'],
        },
        execute: async ({ status }: { status: string }) => {
          const tasks = await this.taskRepository.findByStatus(status as TaskEntity['status']);
          return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
        },
      },
      {
        name: 'wait_for_task',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Poll a task until it reaches a terminal status (completed, failed or cancelled) or a timeout elapses. ' +
          'Use after create_task when you need the final output before continuing. ' +
          'Returns the same detail shape as get_task once the task finishes or times out.',
        parametersSchema: {
          type: 'object',
          properties: {
            taskId: { type: 'string', description: 'The unique identifier of the task to wait on.' },
            timeoutSeconds: { type: 'number', description: 'Max wait time in seconds. Defaults to 120, capped at 600.' },
            pollIntervalSeconds: { type: 'number', description: 'Seconds between status checks. Defaults to 2, minimum 1.' },
          },
          required: ['taskId'],
        },
        execute: async ({
          taskId,
          timeoutSeconds = 120,
          pollIntervalSeconds = 2,
        }: {
          taskId: string;
          timeoutSeconds?: number;
          pollIntervalSeconds?: number;
        }) => {
          const timeoutMs = Math.max(1, Math.min(Math.floor(timeoutSeconds), 600)) * 1000;
          const pollMs = Math.max(1, Math.floor(pollIntervalSeconds)) * 1000;
          const deadline = Date.now() + timeoutMs;

          const mapTaskDetail = (task: TaskEntity) => ({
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
          });

          while (Date.now() <= deadline) {
            const task = await this.taskRepository.findById(taskId);
            if (!task) {
              return WorkspaceToolResultHelper.fail({
                error: `Task ${taskId} not found`,
                code: 'WAIT_FOR_TASK_NOT_FOUND',
              });
            }

            if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
              return WorkspaceToolResultHelper.build('task', 'finished', {
                id: task.id,
                extra: { ...mapTaskDetail(task), timedOut: false },
              });
            }

            const remaining = deadline - Date.now();
            if (remaining <= 0) break;
            await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, remaining)));
          }

          const task = await this.taskRepository.findById(taskId);
          if (!task) {
            return WorkspaceToolResultHelper.fail({
              error: `Task ${taskId} not found`,
              code: 'WAIT_FOR_TASK_NOT_FOUND',
            });
          }

          if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
            return WorkspaceToolResultHelper.build('task', 'finished', { id: task.id, extra: { ...mapTaskDetail(task), timedOut: false } });
          }
          return WorkspaceToolResultHelper.build('task', 'timed_out', {
            id: task.id,
            extra: { ...mapTaskDetail(task), timedOut: true },
          });
        },
      },
      {
        name: 'list_task_comments',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read paginated collaboration comments for a task in the active project. Use to review context left by users or other agents.',
        parametersSchema: {
          type: 'object',
          properties: {
            taskId: { type: 'string', description: 'Task UUID.' },
            stepId: { type: 'string', description: 'Optional step UUID filter.' },
            attempt: { type: 'integer', minimum: 1, description: 'Optional execution attempt filter.' },
            cursor: { type: 'string', description: 'Opaque cursor returned from the previous page.' },
            limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Page size, defaults to 30.' },
          },
          required: ['taskId'],
        },
        execute: async ({
          taskId,
          stepId,
          attempt,
          cursor,
          limit,
          __activeProjectId,
        }: {
          taskId: string;
          stepId?: string;
          attempt?: number;
          cursor?: string;
          limit?: number;
          __activeProjectId?: string | null;
        }) => {
          const task = await this.requireProjectTask(taskId, __activeProjectId);
          if (!this.taskComments) throw new Error('Task comments are unavailable');
          const page = await this.taskComments.list({ taskId: task.id, stepId, attempt, cursor, limit });
          return WorkspaceToolResultHelper.build('task_comments', 'listed', {
            id: task.id,
            extra: {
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
            },
          });
        },
      },
      {
        name: 'post_task_comments',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Add a durable task-level comment as the current agent. Use this to leave findings, decisions, questions, or blockers for the task owner and other agents. The task must belong to the active project.',
        parametersSchema: {
          type: 'object',
          properties: {
            taskId: { type: 'string', description: 'Task UUID.' },
            body: { type: 'string', maxLength: 8000, description: 'Comment text, up to 8000 characters.' },
            evidence: {
              type: 'array',
              maxItems: 20,
              items: {
                type: 'object',
                properties: {
                  kind: { type: 'string', enum: ['message', 'trace_event', 'tool_event', 'file', 'revision', 'comment'] },
                  ref: { type: 'string' },
                  label: { type: 'string' },
                },
                required: ['kind', 'ref'],
              },
            },
          },
          required: ['taskId', 'body'],
        },
        execute: async ({
          taskId,
          body,
          evidence,
          __activeProjectId,
          __activeAgentId,
        }: {
          taskId: string;
          body: string;
          evidence?: TaskCommentEvidence[];
          __activeProjectId?: string | null;
          __activeAgentId?: string | null;
        }) => {
          const task = await this.requireProjectTask(taskId, __activeProjectId);
          if (!this.taskComments) throw new Error('Task comments are unavailable');
          const comment = await this.taskComments.append({
            taskId: task.id,
            body,
            evidence: evidence ?? null,
            authorType: 'agent',
            authorId: __activeAgentId ?? null,
            externalAgent: true,
          });
          return WorkspaceToolResultHelper.build('task_comment', 'posted', {
            id: comment.id,
            extra: { taskId: task.id, createdAt: comment.createdAt, authorId: comment.authorId },
          });
        },
      },
    ]);
  }

  private async requireProjectTask(taskId: string, activeProjectId?: string | null): Promise<TaskEntity> {
    const projectId = activeProjectId;
    if (!projectId) throw new Error('Task access requires an active project');
    const task = await this.taskRepository.findById(taskId);
    if (!task || task.projectId !== projectId) throw new Error(`Task ${taskId} was not found in the active project`);
    return task;
  }
}
