import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';

export const skillTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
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
};
