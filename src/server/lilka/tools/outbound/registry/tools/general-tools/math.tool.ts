import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { all, create } from 'mathjs';

const math = create(all, {
  number: 'BigNumber',
  precision: 64,
});

export const MathTools: Record<string, ToolDefinition> = {
  calculate: {
    name: 'calculate',
    description: 'Safely evaluate mathematical expressions with high precision',
    group: 'system',
    parametersSchema: {
      type: 'object',
      properties: {
        expression: { type: 'string' },
      },
      required: ['expression'],
    },
    async execute({ expression }: { expression: string }) {
      try {
        const result = math.evaluate(expression);
        return result.toString();
      } catch {
        return `Error: invalid expression`;
      }
    },
  },
};
