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
          'Use this to poll for results after initiating an asynchronous execution via execute_task.',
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
          'Initialize a new task for future execution. ' +
          'Tasks are created in a "pending" state and must be manually started using execute_task. ' +
          'A task can represent an agency workflow, a parameterized command, or a raw interaction.',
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
            input: { type: 'string', description: 'The initial prompt or data payload for the task.' },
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
          'Trigger the asynchronous background execution of a "pending" task. ' +
          'This is a fire-and-forget operation that transitions the task status to "running". ' +
          'The actual work is performed by the assigned agents in the background. ' +
          'Monitor progress via get_task.',
        parametersSchema: {
          type: 'object',
          properties: { taskId: { type: 'string', description: 'The unique identifier of the task to launch.' } },
          required: ['taskId'],
        },
        execute: async ({ taskId }: { taskId: string }) => {
          const task = await this.taskRepository.findById(taskId);
          if (!task) return { error: `Task ${taskId} not found` };
          if (task.status !== 'pending') return { error: `Task ${taskId} is not pending (current status: ${task.status})` };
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
        description: 'Filter the task history by their current execution state (pending, running, completed, failed).',
        parametersSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['pending', 'running', 'completed', 'failed'],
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
    ]);
  }
}
