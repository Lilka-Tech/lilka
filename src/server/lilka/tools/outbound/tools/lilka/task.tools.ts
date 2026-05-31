import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import type { TaskType } from '@/server/lilka/tasks/domain/types/task.types';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const TASK_WORKSPACE_TOOL_NAMES = ['list_tasks', 'get_task', 'create_task', 'execute_task', 'list_tasks_by_agency', 'list_tasks_by_status'] as const;

@Injectable()
export class TaskTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    @InjectPinoLogger(TaskTools.name)
    private readonly logger: PinoLogger,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_tasks',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List all tasks in the workspace. Returns id, type, status, associated agency and timestamps. Tasks represent agency executions.',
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
          'Fetch a specific task by ID. Returns every detail including input, output and status. ' +
          'Use this to check the result of an execution after calling execute_task.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the task' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const task = await this.taskRepository.findById(id);
          if (!task) return { error: `Task ${id} não encontrada` };
          return {
            id: task.id,
            type: task.type,
            status: task.status,
            agencyId: task.agencyId ?? null,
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
          'Create a new task for execution. The task is created with status "pending". ' +
          'Use execute_task to start the execution. To execute an agency, set type="agency" and provide the agencyId.',
        parametersSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['raw', 'agency', 'command'],
              description: 'Task type: "agency" to execute an agency, "command" to execute a command, "raw" for direct chat',
            },
            agencyId: { type: 'string', description: 'ID of the agency (required for type="agency")' },
            commandId: { type: 'string', description: 'ID of the command (required for type="command")' },
            input: { type: 'string', description: 'Initial input/prompt for the execution' },
          },
          required: ['type'],
        },
        execute: async ({ type, agencyId, commandId, input }: { type: string; agencyId?: string; commandId?: string; input?: string }) => {
          const task = await this.taskRepository.create({
            type: type as TaskType,
            agencyId,
            commandId,
            input,
          });
          return WorkspaceToolResultHelper.build('task', 'created', {
            id: task?.id,
            navigateTo: { panel: 'TASKS_DASHBOARD' },
            extra: { status: task?.status },
          });
        },
      },
      {
        name: 'execute_task',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Start the execution of a pending task (fire-and-forget). Returns immediately with status "running". ' +
          'Use get_task to check the result later. The task must have status "pending".',
        parametersSchema: {
          type: 'object',
          properties: { taskId: { type: 'string', description: 'ID of the task to execute' } },
          required: ['taskId'],
        },
        execute: async ({ taskId }: { taskId: string }) => {
          const task = await this.taskRepository.findById(taskId);
          if (!task) return { error: `Task ${taskId} não encontrada` };
          if (task.status !== 'pending') return { error: `Task ${taskId} não está pendente (status: ${task.status})` };
          this.executeTaskUseCase.execute(taskId).catch((err) => {
            const stack = err instanceof Error ? err.stack || err.message : String(err);
            this.logger.error(`Execution error for task ${taskId}: ${stack}`, err);
          });
          return WorkspaceToolResultHelper.build('task', 'executing', { id: taskId, extra: { status: 'running' } });
        },
      },
      {
        name: 'list_tasks_by_agency',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List all tasks of a specific agency. Useful to see the execution history of an agency.',
        parametersSchema: {
          type: 'object',
          properties: { agencyId: { type: 'string', description: 'ID of the agency' } },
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
        description: 'List tasks filtered by status. Use this to find pending, running, completed or failed tasks.',
        parametersSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['pending', 'running', 'completed', 'failed'],
              description: 'Status to filter by',
            },
          },
          required: ['status'],
        },
        execute: async ({ status }: { status: string }) => {
          const tasks = await this.taskRepository.findByStatus(status as TaskEntity['status']);
          return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
        },
      },
    ]);
  }
}
