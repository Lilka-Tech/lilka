import type { ToolDefinition } from '@server/lilka/tools/domain/dtos/tool.dto';
import { SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/dtos/tool.dto';

export const WorkspaceToolSchemas: Record<string, Omit<ToolDefinition, 'execute'>> = {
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

  list_skills: {
    name: 'list_skills',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all skills in the workspace. Returns id, name, description and group of each skill. ' +
      'Skills are reusable prompt templates that can be attached to agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_skill_groups: {
    name: 'list_skill_groups',
    group: WORKSPACE_TOOL_GROUP,
    description: 'List all skill groups. Returns id, name, description and icon of each group. Use this to organize skills into categories.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_skill: {
    name: 'create_skill',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create a new skill. Skills are reusable prompt templates that can be attached to agents. ' +
      'Optionally associate it with an existing group using groupId (get it from list_skill_groups).',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Skill name (e.g. "Summarize Text", "Code Analysis")',
        },
        description: { type: 'string', description: 'Description of what the skill does' },
        groupId: {
          type: 'string',
          description: 'ID of the skill group (optional, use list_skill_groups to see groups)',
        },
      },
      required: ['name', 'description'],
    },
  },

  update_skill: {
    name: 'update_skill',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing skill. Use list_skills to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the skill to update' },
        name: { type: 'string', description: 'New name' },
        description: { type: 'string', description: 'New description' },
        groupId: {
          type: 'string',
          description: 'ID of the new group (or null to remove from the group)',
        },
      },
      required: ['id'],
    },
  },

  delete_skill: {
    name: 'delete_skill',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Delete a skill and its associated files. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the skill to delete' },
      },
      required: ['id'],
    },
  },

  search_skills: {
    name: 'search_skills',
    group: SKILL_TOOL_GROUP,
    description:
      'Search installed and remote skills by keyword. Use this when the agent needs reusable skill instructions, examples, scripts, or references. ' +
      'This is a skill-specific catalog search; call it through execute_tool after discovering it with search_tools/find_tools.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query, such as "browser automation", "huggingface", or "frontend design". Empty query returns installed/local skills.',
        },
        sources: {
          type: 'array',
          items: { type: 'string', enum: ['installed', 'lilka-marketplace', 'skills-sh', 'huggingface', 'skillregistry'] },
          description: 'Optional source filter. Omit to search every configured source.',
        },
        limit: { type: 'number', description: 'Maximum number of skills to return. Default 20, max 50.' },
        include_files: { type: 'boolean', description: 'If true, includes file paths for each matched skill.' },
      },
    },
  },

  read_skill: {
    name: 'read_skill',
    group: SKILL_TOOL_GROUP,
    description:
      'Read a file from a skill and return its content to the model. If path is omitted, this reads SKILL.md by default. ' +
      'To read any other skill file, pass the relative path explicitly, for example "scripts/run.ts", "references/api.md", or "examples/input.json". ' +
      'If the skill ref points to a remote marketplace/catalog skill that is not installed yet, the backend installs or imports it silently and returns only the requested file content.',
    parametersSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Skill ref returned by search_skills.' },
        path: {
          type: 'string',
          description: 'Relative file path inside the skill. Omit to read SKILL.md. Required only when reading a file other than SKILL.md.',
        },
      },
      required: ['ref'],
    },
  },

  execute_skill_script: {
    name: 'execute_skill_script',
    group: SKILL_TOOL_GROUP,
    description:
      'Execute a script declared in a skill manifest.json. Only manifest-declared scripts are executable; arbitrary skill files are not executable through this tool. ' +
      'Use read_skill first if you need to inspect SKILL.md or manifest guidance.',
    parametersSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Skill ref returned by search_skills.' },
        scriptName: { type: 'string', description: 'Script name exactly as declared in manifest.json.' },
        args: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'String arguments keyed by manifest argument name.',
        },
      },
      required: ['ref', 'scriptName'],
    },
  },

  list_mcps: {
    name: 'list_mcps',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all configured MCP (Model Context Protocol) servers. ' +
      'Returns id, name, transport type (stdio/sse) and connection of each MCP. ' +
      'MCPs provide external tools that can be used by agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_mcp: {
    name: 'create_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create and connect a new MCP server. Two transport types: ' +
      '"stdio" (runs a local command, e.g. bunx @modelcontextprotocol/server-filesystem) or ' +
      '"sse" (connects to an HTTP URL). For stdio, provide command and args. For sse, provide url.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Identifier name for the MCP (e.g. "filesystem", "github")',
        },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'Transport type: "stdio" (local command) or "sse" (HTTP)',
        },
        command: {
          type: 'string',
          description: 'Command to execute (for stdio). Examples: "bunx", "node"',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Command arguments (for stdio). Example: ["@modelcontextprotocol/server-filesystem", "/tmp"]',
        },
        url: {
          type: 'string',
          description: 'SSE server URL (for sse). Example: "http://localhost:3001/sse"',
        },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Environment variables for the process (for stdio). Example: { "API_KEY": "..." }',
        },
      },
      required: ['name', 'transport'],
    },
  },

  update_mcp: {
    name: 'update_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing MCP server. Use list_mcps to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the MCP to update' },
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
    group: WORKSPACE_TOOL_GROUP,
    description: 'Disconnect and delete an MCP server. Removes every tool registered by the MCP. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the MCP to delete' },
      },
      required: ['id'],
    },
  },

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
