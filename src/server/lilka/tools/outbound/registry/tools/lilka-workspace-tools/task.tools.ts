import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const taskTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_tasks: {
    name: 'list_tasks',
    group: WORKSPACE_TOOL_GROUP,
    description: 'List all tasks in the workspace. Returns id, type, status, associated agency and timestamps. Tasks represent agency executions.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  get_task: {
    name: 'get_task',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Fetch a specific task by ID. Returns every detail including input, output and status. ' +
      'Use this to check the result of an execution after calling execute_task.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the task' },
      },
      required: ['id'],
    },
  },

  create_task: {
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
        agencyId: {
          type: 'string',
          description: 'ID of the agency (required for type="agency")',
        },
        commandId: {
          type: 'string',
          description: 'ID of the command (required for type="command")',
        },
        input: { type: 'string', description: 'Initial input/prompt for the execution' },
      },
      required: ['type'],
    },
  },

  execute_task: {
    name: 'execute_task',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Start the execution of a pending task (fire-and-forget). Returns immediately with status "running". ' +
      'Use get_task to check the result later. The task must have status "pending".',
    parametersSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'ID of the task to execute' },
      },
      required: ['taskId'],
    },
  },

  list_tasks_by_agency: {
    name: 'list_tasks_by_agency',
    group: WORKSPACE_TOOL_GROUP,
    description: 'List all tasks of a specific agency. Useful to see the execution history of an agency.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'ID of the agency' },
      },
      required: ['agencyId'],
    },
  },

  list_tasks_by_status: {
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
  },
};
