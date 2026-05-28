import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const JsonTools: Record<string, ToolDefinition> = {
  // biome-ignore lint/style/useNamingConvention: external tool name exposed to LLM agents
  json_parse: {
    name: 'json_parse',
    description: 'Parse JSON string',
    group: 'system',
    parametersSchema: {
      type: 'object',
      properties: {
        json: { type: 'string' },
      },
      required: ['json'],
    },
    async execute({ json }) {
      return JSON.parse(json);
    },
  },
};
