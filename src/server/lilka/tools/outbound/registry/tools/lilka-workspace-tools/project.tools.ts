import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const projectTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_projects: {
    name: 'list_projects',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all projects in the workspace. Returns id, name, emoji, description, linkedAgencyId and linkedAgentId of each project. ' +
      'Use this to discover existing projects before creating or modifying.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_project: {
    name: 'create_project',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a new project. Projects are containers that group agencies and agents for visual organization. ' +
      'After creating, you can link agencies and agents to the project.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Project name (e.g. "Marketing", "Product Launch")',
        },
        emoji: {
          type: 'string',
          description: 'Emoji icon for the project (e.g. "🚀", "📊"). Optional.',
        },
        description: {
          type: 'string',
          description: 'Description of the project purpose',
        },
      },
      required: ['name'],
    },
  },

  update_project: {
    name: 'update_project',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing project. Lets you change name, emoji and description. Use list_projects to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the project to update' },
        name: { type: 'string', description: 'New name' },
        emoji: { type: 'string', description: 'New emoji icon' },
        description: { type: 'string', description: 'New description' },
      },
      required: ['id'],
    },
  },

  delete_project: {
    name: 'delete_project',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete a project. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the project to delete' },
      },
      required: ['id'],
    },
  },

  link_agency_to_project: {
    name: 'link_agency_to_project',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Link an agency to a project. This creates a visual association between the agency and the project. ' +
      'Use list_projects and list_agencies to find the IDs.',
    parametersSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'ID of the project' },
        agencyId: { type: 'string', description: 'ID of the agency to link' },
      },
      required: ['projectId', 'agencyId'],
    },
  },

  unlink_agency_from_project: {
    name: 'unlink_agency_from_project',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Unlink an agency from a project. Removes the visual association.',
    parametersSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'ID of the project to unlink the agency from' },
      },
      required: ['projectId'],
    },
  },

  link_agent_to_project: {
    name: 'link_agent_to_project',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Link an agent to a project. This creates a visual association between the agent and the project. ' +
      'Use list_projects and list_agents to find the IDs.',
    parametersSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'ID of the project' },
        agentId: { type: 'string', description: 'ID of the agent to link' },
      },
      required: ['projectId', 'agentId'],
    },
  },

  unlink_agent_from_project: {
    name: 'unlink_agent_from_project',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Unlink an agent from a project. Removes the visual association.',
    parametersSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'ID of the project to unlink the agent from' },
      },
      required: ['projectId'],
    },
  },
};
