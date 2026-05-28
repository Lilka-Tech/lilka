import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const agencyTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_agencies: {
    name: 'list_agencies',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all agencies in the workspace. Returns id, name and description of each agency. ' +
      'Use this to discover existing agencies before creating or modifying. ' +
      'An agency is a workflow of sequential steps executed by agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_agents: {
    name: 'list_agents',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all agents in the workspace. Returns id, name and description of each agent. ' +
      'Agents are AI personas with their own system prompt and model. ' +
      'Use this to find existing agents that can be reused across agency steps.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_steps: {
    name: 'list_steps',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all steps of a specific agency. Returns id, name, description, order (position in sequence), ' +
      'agentId (assigned agent), parentId (if it is a parallel step) and subAgencyId (attached sub-agency). ' +
      'Use this to inspect an agency structure before modifying it.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'ID of the agency whose steps will be listed' },
      },
      required: ['agencyId'],
    },
  },

  create_agency: {
    name: 'create_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a new agency (workflow). An agency is a pipeline of sequential steps where each step is executed by a specialized agent. ' +
      'The output of one step feeds the next one. ' +
      'IMPORTANT: after creating the agency you MUST create the agents (create_agent) and the steps (create_step) so the agency is usable. ' +
      'An agency without steps is useless.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Agency name (e.g. "Ideas to Script")',
        },
        description: {
          type: 'string',
          description: 'Detailed description of the agency purpose and behavior',
        },
        outputPath: {
          type: 'string',
          description:
            'Directory where the RESULTS of the execution will be saved (not where the agency itself is stored). Examples: "~/Downloads", "./output". Default: ./output',
        },
      },
      required: ['name', 'description'],
    },
  },

  create_agent: {
    name: 'create_agent',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a new agent (AI persona). Each agent has a specialized role defined by its systemPrompt. ' +
      'Agents are used inside agency steps to execute specific tasks. ' +
      'When creating, define a detailed systemPrompt explaining the role, response style and expected output format. ' +
      'After creation, store the returned ID so you can use it in create_step.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Descriptive agent name (e.g. "Trend Researcher", "Screenwriter")',
        },
        description: { type: 'string', description: 'Short description of the agent role' },
        systemPrompt: {
          type: 'string',
          description:
            'Detailed instructions for the agent. Define: role, specialty, expected output format, tone of voice, and how it should process the received input. The more detailed, the better the result.',
        },
      },
      required: ['name', 'description', 'systemPrompt'],
    },
  },

  create_step: {
    name: 'create_step',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a new step inside an agency. Steps are executed sequentially by their order. ' +
      'Each step receives the output of the previous step as input and must have an assigned agent (agentId). ' +
      'CORRECT FLOW: 1) create agents with create_agent, 2) create the agency with create_agency, 3) create steps with create_step using the agent and agency IDs. ' +
      'The step with order=0 is the first to execute (receives the initial user input).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'ID of the agency where the step will be added' },
        name: {
          type: 'string',
          description: 'Descriptive step name (e.g. "Market Research", "Script Writing")',
        },
        order: {
          type: 'number',
          description:
            'Position of the step in the execution sequence (starts at 0). Order 0 = first step, 1 = second, etc. Steps without order are appended at the end.',
        },
        agentId: {
          type: 'string',
          description: 'ID of the agent that will execute this step. Get it from create_agent or list_agents. Without an agent, the step cannot execute.',
        },
        description: {
          type: 'string',
          description: 'Description of what this step does and which output it produces for the next step',
        },
      },
      required: ['agencyId', 'name'],
    },
  },

  add_parallel_step: {
    name: 'add_parallel_step',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Add a parallel step as a child of an existing step. Parallel steps execute simultaneously at the same point in the workflow. ' +
      'Useful when multiple independent tasks need to run at the same time (e.g. web research + trend analysis in parallel).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'ID of the agency' },
        parentStepId: {
          type: 'string',
          description: 'ID of the parent step to which this parallel step will be attached',
        },
        name: { type: 'string', description: 'Parallel step name' },
      },
      required: ['agencyId', 'parentStepId', 'name'],
    },
  },

  set_step_sub_agency: {
    name: 'set_step_sub_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Attach a sub-agency to a step. The sub-agency is a complete workflow that will run as part of the step. ' +
      'Useful for composing complex workflows where a step needs to execute an entire pipeline.',
    parametersSchema: {
      type: 'object',
      properties: {
        stepId: { type: 'string', description: 'ID of the step that will receive the sub-agency' },
        subAgencyId: {
          type: 'string',
          description: 'ID of the agency to be used as sub-agency',
        },
      },
      required: ['stepId', 'subAgencyId'],
    },
  },

  create_command: {
    name: 'create_command',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a command (shortcut) for an agent. Commands allow running an agent with a preconfigured input template. ' +
      'The template may contain {{input}} as a placeholder for user input. ' +
      'Example: a template "Summarize the following text: {{input}}" lets the user paste any text and the agent will summarize it.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Command name (e.g. "Summarize Text", "Generate Ideas")',
        },
        description: { type: 'string', description: 'Description of what the command does' },
        agentId: { type: 'string', description: 'ID of the agent that will execute the command' },
        inputTemplate: {
          type: 'string',
          description: 'Input template with {{input}} as placeholder. Example: "Translate to English: {{input}}"',
        },
      },
      required: ['name', 'description', 'agentId'],
    },
  },
};
