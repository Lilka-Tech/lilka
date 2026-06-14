import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';

export const JsonTools: Record<string, ToolDefinition> = {
  json_parse: {
    name: 'json_parse',
    description:
      'Parse a JSON string into a structured object. Use when a previous tool returned JSON as text and you need reliable structured fields for reasoning or subsequent tool arguments. Throws if the input is not valid JSON.',
    group: 'system',
    parametersSchema: {
      type: 'object',
      properties: {
        json: { type: 'string', description: 'Raw JSON text to parse.' },
      },
      required: ['json'],
    },
    async execute({ json }) {
      return JSON.parse(json);
    },
  },
};
