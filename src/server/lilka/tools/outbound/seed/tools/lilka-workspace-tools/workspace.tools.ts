import type { ToolDefinition } from '../../../../domain/types/tool.type.js';

export const WorkspaceToolSchemas: Record<string, Omit<ToolDefinition, 'execute'>> = {
  // ── READ ──────────────────────────────────────────────────────────────
  list_agencies: {
    name: 'list_agencies',
    group: 'workspace',
    description:
      'List all agencies in the workspace. Returns id, name, and description of each agency. ' +
      'Use to discover existing agencies before creating or modifying. ' +
      'Each agency is a workflow with sequential steps executed by agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_agents: {
    name: 'list_agents',
    group: 'workspace',
    description:
      'List all agents in the workspace. Returns id, name, and description of each agent. ' +
      'Agents are AI personas with their own system prompt and model. ' +
      'Use to find existing agents that can be reused in agency steps.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_steps: {
    name: 'list_steps',
    group: 'workspace',
    description:
      'List all steps (stages) of a specific agency. Returns id, name, description, ' +
      'order (position in sequence), agentId (assigned agent), parentId (if it is a parallel step), ' +
      'and subAgencyId (attached sub-agency). Use to see the current structure of an agency before modifying it.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID of the agency whose steps will be listed' },
      },
      required: ['agencyId'],
    },
  },

  // ── CREATE ────────────────────────────────────────────────────────────
  create_agency: {
    name: 'create_agency',
    group: 'workspace',
    description:
      'Create a new agency (workflow). An agency is a pipeline of sequential steps where each step ' +
      'is executed by a specialized agent. The output of one step feeds the next. ' +
      'IMPORTANT: After creating the agency, you MUST create the agents (create_agent) and the steps (create_step) ' +
      'for the agency to work. An agency without steps is useless.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Agency name (e.g., "Transforming Ideas into Scripts")',
        },
        description: {
          type: 'string',
          description: 'Detailed description of the agency\'s purpose and operation',
        },
        outputPath: {
          type: 'string',
          description:
            'Directory path where execution RESULTS will be saved (not where the agency is stored). ' +
            'E.g., "~/Downloads", "./output". Default: ./output',
        },
      },
      required: ['name', 'description'],
    },
  },

  create_agent: {
    name: 'create_agent',
    group: 'workspace',
    description:
      'Create a new agent (AI persona). Each agent has a specialized role defined by its systemPrompt. ' +
      'Agents are used within agency steps to execute specific tasks. ' +
      'When creating, define a detailed systemPrompt explaining the role, response style, and expected output format. ' +
      'After creating, store the returned ID to use in create_step.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Descriptive agent name (e.g., "Trend Researcher", "Scriptwriter")',
        },
        description: { type: 'string', description: 'Short description of the agent\'s role' },
        systemPrompt: {
          type: 'string',
          description:
            'Detailed instructions for the agent. Define: role, specialty, expected output format, ' +
            'tone of voice, and how it should process the received input. The more detailed, the better the result.',
        },
      },
      required: ['name', 'description', 'systemPrompt'],
    },
  },

  create_step: {
    name: 'create_step',
    group: 'workspace',
    description:
      'Create a new step (stage) within an agency. Steps are executed sequentially by order. ' +
      'Each step receives the output of the previous step as input and must have an assigned agent (agentId). ' +
      'CORRECT FLOW: 1) Create agents with create_agent, 2) Create agency with create_agency, ' +
      '3) Create steps with create_step using the agent and agency IDs. ' +
      'Step order=0 is the first to execute (receives the user\'s initial input).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID of the agency where the step will be added' },
        name: {
          type: 'string',
          description: 'Descriptive step name (e.g., "Market Research", "Script Writing")',
        },
        order: {
          type: 'number',
          description:
            'Step position in the execution sequence (starts at 0). ' +
            'Order 0 = first step, 1 = second, etc. Steps without order are added to the end.',
        },
        agentId: {
          type: 'string',
          description:
            'UUID of the agent that will execute this step. Get the ID when creating the agent with create_agent ' +
            'or when listing agents with list_agents. Without an agent, the step cannot execute.',
        },
        description: {
          type: 'string',
          description: 'Description of what this step does and what output it produces for the next step',
        },
      },
      required: ['agencyId', 'name'],
    },
  },

  add_parallel_step: {
    name: 'add_parallel_step',
    group: 'workspace',
    description:
      'Add a parallel step as a child of an existing step. Parallel steps execute simultaneously ' +
      'at the same point in the workflow. Useful when multiple independent tasks need to run at the same time ' +
      '(e.g., web research + trend analysis at the same time).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID of the agency' },
        parentStepId: {
          type: 'string',
          description: 'UUID of the parent step to which this parallel step will be added',
        },
        name: { type: 'string', description: 'Name of the parallel step' },
      },
      required: ['agencyId', 'parentStepId', 'name'],
    },
  },

  set_step_sub_agency: {
    name: 'set_step_sub_agency',
    group: 'workspace',
    description:
      'Attach a sub-agency to a step. The sub-agency is a complete workflow that will be executed as part ' +
      'of the step. Useful for composing complex workflows where a step needs to execute another entire pipeline.',
    parametersSchema: {
      type: 'object',
      properties: {
        stepId: { type: 'string', description: 'UUID of the step that will receive the sub-agency' },
        subAgencyId: {
          type: 'string',
          description: 'UUID of the agency that will be used as a sub-agency',
        },
      },
      required: ['stepId', 'subAgencyId'],
    },
  },

  create_command: {
    name: 'create_command',
    group: 'workspace',
    description:
      'Create a command (shortcut) for an agent. Commands allow executing an agent with a pre-configured ' +
      'input template. The template can contain {{input}} as a placeholder for the user\'s input. ' +
      'E.g., template "Summarize the following text: {{input}}" allows the user to paste text and the agent will summarize it.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Command name (e.g., "Summarize Text", "Generate Ideas")',
        },
        description: { type: 'string', description: 'Description of what the command does' },
        agentId: { type: 'string', description: 'UUID of the agent that will execute the command' },
        inputTemplate: {
          type: 'string',
          description:
            'Input template with {{input}} as placeholder. E.g., "Translate to English: {{input}}"',
        },
      },
      required: ['name', 'description', 'agentId'],
    },
  },

  // ── UPDATE ────────────────────────────────────────────────────────────
  update_agency: {
    name: 'update_agency',
    group: 'workspace',
    description:
      'Update an existing agency. Allows changing name and description. ' +
      'Use list_agencies to find the agency ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the agency to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
      },
      required: ['id'],
    },
  },

  update_agent: {
    name: 'update_agent',
    group: 'workspace',
    description:
      'Update an existing agent. Allows changing name, description, and system prompt. ' +
      'Use list_agents to find the agent ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the agent to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        systemPrompt: { type: 'string', description: 'New system prompt' },
      },
      required: ['id'],
    },
  },

  update_step: {
    name: 'update_step',
    group: 'workspace',
    description:
      'Update an existing step. Allows changing name, description, assigned agent, sub-agency, ' +
      'and number of re-executions. Use list_steps to find the step ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the step to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        agentId: { type: 'string', description: 'UUID of the new agent to assign' },
        subAgencyId: { type: 'string', description: 'UUID of the sub-agency to attach' },
        numberOfReexecutions: {
          type: 'number',
          description: 'Number of times the step should be re-executed',
        },
      },
      required: ['id'],
    },
  },

  // ── DELETE ────────────────────────────────────────────────────────────
  delete_agency: {
    name: 'delete_agency',
    group: 'workspace',
    description: 'Delete an agency and all its steps. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the agency to delete' },
      },
      required: ['id'],
    },
  },

  delete_agent: {
    name: 'delete_agent',
    group: 'workspace',
    description:
      'Delete an agent. WARNING: if the agent is assigned to steps, those steps will be left without an agent.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the agent to delete' },
      },
      required: ['id'],
    },
  },

  delete_step: {
    name: 'delete_step',
    group: 'workspace',
    description: 'Delete a step from an agency.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the step to delete' },
      },
      required: ['id'],
    },
  },

  // ── SKILLS ─────────────────────────────────────────────────────────────
  list_skills: {
    name: 'list_skills',
    group: 'workspace',
    description:
      'List all skills in the workspace. Returns id, name, description, and group of each skill. ' +
      'Skills are reusable prompt templates that can be assigned to agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_skill_groups: {
    name: 'list_skill_groups',
    group: 'workspace',
    description:
      'List all skill groups. Returns id, name, description, and icon of each group. ' +
      'Use to organize skills into categories.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_skill: {
    name: 'create_skill',
    group: 'workspace',
    description:
      'Create a new skill. Skills are reusable prompt templates that can be assigned to agents. ' +
      'Optionally associate with an existing group using groupId (get via list_skill_groups).',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Skill name (e.g., "Summarize Text", "Code Analysis")',
        },
        description: { type: 'string', description: 'Description of what the skill does' },
        groupId: {
          type: 'string',
          description: 'UUID of the skill group (optional, use list_skill_groups to see groups)',
        },
      },
      required: ['name', 'description'],
    },
  },

  update_skill: {
    name: 'update_skill',
    group: 'workspace',
    description: 'Update an existing skill. Use list_skills to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the skill to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        groupId: {
          type: 'string',
          description: 'UUID of the new group (or null to remove from group)',
        },
      },
      required: ['id'],
    },
  },

  delete_skill: {
    name: 'delete_skill',
    group: 'workspace',
    description: 'Delete a skill and its associated files. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the skill to delete' },
      },
      required: ['id'],
    },
  },

  // ── MCP ────────────────────────────────────────────────────────────────
  list_mcps: {
    name: 'list_mcps',
    group: 'workspace',
    description:
      'List all configured MCP (Model Context Protocol) servers. ' +
      'Returns id, name, transport type (stdio/sse), and connection of each MCP. ' +
      'MCPs provide external tools that can be used by agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_mcp: {
    name: 'create_mcp',
    group: 'workspace',
    description:
      'Create and connect a new MCP server. Two transport types: ' +
      '"stdio" (runs a local command, e.g., npx @modelcontextprotocol/server-filesystem) or ' +
      '"sse" (connects to an HTTP URL). For stdio, provide command and args. For sse, provide url.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'MCP identifier name (e.g., "filesystem", "github")',
        },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'Transport type: "stdio" (local command) or "sse" (HTTP)',
        },
        command: {
          type: 'string',
          description: 'Command to execute (for stdio). E.g., "npx", "node"',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Command arguments (for stdio). E.g., ["@modelcontextprotocol/server-filesystem", "/tmp"]',
        },
        url: {
          type: 'string',
          description: 'SSE server URL (for sse). E.g., "http://localhost:3001/sse"',
        },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            'Environment variables for the process (for stdio). E.g., { "API_KEY": "..." }',
        },
      },
      required: ['name', 'transport'],
    },
  },

  update_mcp: {
    name: 'update_mcp',
    group: 'workspace',
    description: 'Update an existing MCP server. Use list_mcps to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the MCP to update' },
        name: { type: 'string', description: 'New name' },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'New transport type',
        },
        command: { type: 'string', description: 'New command (for stdio)' },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'New arguments (for stdio)',
        },
        url: { type: 'string', description: 'New URL (for sse)' },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'New environment variables',
        },
      },
      required: ['id'],
    },
  },

  delete_mcp: {
    name: 'delete_mcp',
    group: 'workspace',
    description:
      'Disconnect and delete an MCP server. Removes all tools registered by the MCP. ' +
      'This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the MCP to delete' },
      },
      required: ['id'],
    },
  },

  // ── TRIGGERS ───────────────────────────────────────────────────────────
  list_triggers: {
    name: 'list_triggers',
    group: 'workspace',
    description:
      'List all filesystem triggers. Triggers monitor folders and automatically ' +
      'start an agency execution when files are added or modified.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_trigger: {
    name: 'create_trigger',
    group: 'workspace',
    description:
      'Create a filesystem trigger. Monitors a folder and automatically executes an agency ' +
      'when files are added or modified. Use list_agencies to get the agencyId.',
    parametersSchema: {
      type: 'object',
      properties: {
        folderPath: {
          type: 'string',
          description: 'Path of the folder to monitor (e.g., "~/Downloads", "./input")',
        },
        agencyId: {
          type: 'string',
          description: 'UUID of the agency to execute when a file is detected',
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
          description: 'Glob pattern to filter files (e.g., "*.pdf", "*.{jpg,png}"). Optional.',
        },
      },
      required: ['folderPath', 'agencyId'],
    },
  },

  update_trigger: {
    name: 'update_trigger',
    group: 'workspace',
    description: 'Update an existing trigger. Use list_triggers to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the trigger to update' },
        folderPath: { type: 'string', description: 'New folder path' },
        agencyId: { type: 'string', description: 'UUID of the new agency' },
        isActive: { type: 'boolean', description: 'Activate or deactivate' },
        watchForAdditions: { type: 'boolean', description: 'Monitor additions' },
        watchForModifications: { type: 'boolean', description: 'Monitor modifications' },
        filePattern: { type: 'string', description: 'New glob pattern' },
      },
      required: ['id'],
    },
  },

  delete_trigger: {
    name: 'delete_trigger',
    group: 'workspace',
    description: 'Delete a trigger. Folder monitoring will be stopped.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the trigger to delete' },
      },
      required: ['id'],
    },
  },

  // ── TASKS ──────────────────────────────────────────────────────────────
  list_tasks: {
    name: 'list_tasks',
    group: 'workspace',
    description:
      'List all tasks in the workspace. Returns id, type, status, associated agency, and timestamps. ' +
      'Tasks represent agency executions.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  get_task: {
    name: 'get_task',
    group: 'workspace',
    description:
      'Get a specific task by ID. Returns all details including input, output, and status. ' +
      'Use to check the result of an execution after using execute_task.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID of the task' },
      },
      required: ['id'],
    },
  },

  create_task: {
    name: 'create_task',
    group: 'workspace',
    description:
      'Create a new task for execution. The task is created with status "pending". ' +
      'Use execute_task to start execution. To execute an agency, ' +
      'set type="agency" and provide the agencyId.',
    parametersSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['raw', 'agency', 'command'],
          description:
            'Task type: "agency" to execute an agency, "command" to execute a command, "raw" for direct chat',
        },
        agencyId: {
          type: 'string',
          description: 'UUID of the agency (required for type="agency")',
        },
        commandId: {
          type: 'string',
          description: 'UUID of the command (required for type="command")',
        },
        input: { type: 'string', description: 'Initial input/prompt for execution' },
      },
      required: ['type'],
    },
  },

  execute_task: {
    name: 'execute_task',
    group: 'workspace',
    description:
      'Start execution of a pending task (fire-and-forget). Returns immediately with status "running". ' +
      'Use get_task to check the result later. The task must have status "pending".',
    parametersSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'UUID of the task to execute' },
      },
      required: ['taskId'],
    },
  },

  list_tasks_by_agency: {
    name: 'list_tasks_by_agency',
    group: 'workspace',
    description:
      'List all tasks of a specific agency. Useful for viewing the execution history of an agency.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID of the agency' },
      },
      required: ['agencyId'],
    },
  },

  list_tasks_by_status: {
    name: 'list_tasks_by_status',
    group: 'workspace',
    description:
      'List tasks filtered by status. Use to find pending, running, completed, or failed tasks.',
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
