import type { ToolDefinition } from '../../../domain/types/tool.types';

const EMPTY_SCHEMA: ToolDefinition['parametersSchema'] = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

export const PROGRESSIVE_TOOL_INSTRUCTIONS_NAME = 'progressive_tool_instructions';
export const PROGRESSIVE_SKILL_INSTRUCTIONS_NAME = 'progressive_skill_instructions';
export const PROGRESSIVE_MCP_INSTRUCTIONS_NAME = 'progressive_mcp_instructions';

export const InstructionTools: Record<string, ToolDefinition> = {
  [PROGRESSIVE_TOOL_INSTRUCTIONS_NAME]: {
    name: PROGRESSIVE_TOOL_INSTRUCTIONS_NAME,
    description: [
      'Tools in progressive discovery mode:',
      '- Browse groups with `list_tools({})` or inspect signatures with `list_tools({ group, format: "typescript" })` and `search_tools({ query, format: "typescript" })` (`group:`, `name:`, `tag:`, `mcp:`, or `names: [...]`).',
      '- Run one tool via `execute_tools({ name, args })` (required for `create_task`, `wait_for_task`, `spawn_subagent*`; prefer `execute_tools({ name: "file_write", args: { path, content } })` for full files with backticks). In Line stations, call `send_task` directly.',
      '- Batch multiple calls via `execute_tools({ code_mode: true, code })` (`await tools.<name>(args)`, `Promise.all([...])`, tool calls only — no direct filesystem I/O).',
    ].join('\n'),
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
  [PROGRESSIVE_MCP_INSTRUCTIONS_NAME]: {
    name: PROGRESSIVE_MCP_INSTRUCTIONS_NAME,
    description:
      'MCP tools share the same discovery catalog under group `mcp`: discover with `list_tools({ group: "mcp" })` or `search_tools` (`mcp:<server>`) and run with `execute_tools`.',
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
  [PROGRESSIVE_SKILL_INSTRUCTIONS_NAME]: {
    name: PROGRESSIVE_SKILL_INSTRUCTIONS_NAME,
    description:
      'Discover attached skill tools (`search_skills`, `read_skill`, `execute_skill_script`) via `list_tools({ group: "skills" })` and execute with `execute_tools`.',
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
};
