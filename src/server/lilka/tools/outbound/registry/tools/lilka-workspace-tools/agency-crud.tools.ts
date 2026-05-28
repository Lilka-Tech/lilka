import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const agencyCrudTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  update_agency: {
    name: 'update_agency',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing agency. Lets you change name and description. Use list_agencies to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the agency to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
      },
      required: ['id'],
    },
  },

  update_agent: {
    name: 'update_agent',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing agent. Lets you change name, description and system prompt. Use list_agents to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the agent to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        systemPrompt: { type: 'string', description: 'New system prompt' },
      },
      required: ['id'],
    },
  },

  update_step: {
    name: 'update_step',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Update an existing step. Lets you change name, description, assigned agent, sub-agency and number of re-executions. Use list_steps to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the step to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        agentId: { type: 'string', description: 'ID of the new agent to assign' },
        subAgencyId: { type: 'string', description: 'ID of the sub-agency to attach' },
        numberOfReexecutions: {
          type: 'number',
          description: 'Number of times the step should be re-executed',
        },
      },
      required: ['id'],
    },
  },

  delete_agency: {
    name: 'delete_agency',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete an agency and all its steps. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the agency to delete' },
      },
      required: ['id'],
    },
  },

  delete_agent: {
    name: 'delete_agent',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete an agent. WARNING: if the agent is assigned to steps, those steps will be left without an agent.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the agent to delete' },
      },
      required: ['id'],
    },
  },

  delete_step: {
    name: 'delete_step',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete a step from an agency.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the step to delete' },
      },
      required: ['id'],
    },
  },
};
