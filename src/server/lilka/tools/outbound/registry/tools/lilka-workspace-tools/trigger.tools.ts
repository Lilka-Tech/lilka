import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const triggerTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_triggers: {
    name: 'list_triggers',
    group: WORKSPACE_TOOL_GROUP,
    description: 'List all filesystem triggers. Triggers monitor folders and automatically start the execution of an agency when files are added or modified.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_trigger: {
    name: 'create_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a filesystem trigger. Monitors a folder and automatically runs an agency when files are added or modified. ' +
      'Use list_agencies to obtain the agencyId.',
    parametersSchema: {
      type: 'object',
      properties: {
        folderPath: {
          type: 'string',
          description: 'Path of the folder to monitor (e.g. "~/Downloads", "./input")',
        },
        agencyId: {
          type: 'string',
          description: 'ID of the agency to execute when a file is detected',
        },
        isActive: { type: 'boolean', description: 'Whether the trigger is active (default: true)' },
        watchForAdditions: {
          type: 'boolean',
          description: 'Monitor file additions (default: true)',
        },
        watchForModifications: {
          type: 'boolean',
          description: 'Monitor file modifications (default: false)',
        },
        filePattern: {
          type: 'string',
          description: 'Glob pattern to filter files (e.g. "*.pdf", "*.{jpg,png}"). Optional.',
        },
      },
      required: ['folderPath', 'agencyId'],
    },
  },

  update_trigger: {
    name: 'update_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing trigger. Use list_triggers to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the trigger to update' },
        folderPath: { type: 'string', description: 'New folder path' },
        agencyId: { type: 'string', description: 'ID of the new agency' },
        isActive: { type: 'boolean', description: 'Enable or disable' },
        watchForAdditions: { type: 'boolean', description: 'Monitor additions' },
        watchForModifications: { type: 'boolean', description: 'Monitor modifications' },
        filePattern: { type: 'string', description: 'New glob pattern' },
      },
      required: ['id'],
    },
  },

  delete_trigger: {
    name: 'delete_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete a trigger. Folder monitoring will be stopped.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the trigger to delete' },
      },
      required: ['id'],
    },
  },
};
