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
      'Ferramentas em modo progressive:',
      '- Use search_tools para descobrir ferramentas operacionais disponíveis e seus schemas.',
      '- Use execute_tool para executar uma ferramenta operacional descoberta.',
    ].join('\n'),
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
  [PROGRESSIVE_MCP_INSTRUCTIONS_NAME]: {
    name: PROGRESSIVE_MCP_INSTRUCTIONS_NAME,
    description: [
      'MCP em modo progressive:',
      '- Use find_mcp para descobrir ferramentas MCP disponíveis e seus schemas.',
      '- Use execute_mcp para executar uma ferramenta MCP descoberta.',
    ].join('\n'),
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
  [PROGRESSIVE_SKILL_INSTRUCTIONS_NAME]: {
    name: PROGRESSIVE_SKILL_INSTRUCTIONS_NAME,
    description: [
      'Skills em modo progressive:',
      '- Use search_tools para descobrir search_skills, read_skill e execute_skill_script quando precisar de skills.',
      '- Use execute_tool para chamar search_skills, read_skill e execute_skill_script.',
      '- read_skill lê SKILL.md por padrão quando path não é informado.',
      '- execute_skill_script só executa scripts declarados no manifest.json da skill.',
    ].join('\n'),
    group: 'ai',
    parametersSchema: EMPTY_SCHEMA,
    dbSource: 'instruction',
  },
};
