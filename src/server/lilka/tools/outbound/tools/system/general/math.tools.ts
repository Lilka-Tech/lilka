import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';

const loadMath = lazyModule(async () => {
  const { all, create } = await import('mathjs');
  return create(all, { number: 'BigNumber', precision: 64 });
});

export const MathTools: Record<string, ToolDefinition> = {
  calculate: {
    name: 'calculate',
    description:
      'Evaluate a mathematical expression with high precision using mathjs BigNumber arithmetic. Use for deterministic calculations, unit conversions, percentages, and formula checks. Returns the numeric result as a string or an error for invalid expressions.',
    group: 'system',
    parametersSchema: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'Mathematical expression to evaluate, such as "((1200 - 930) / 930) * 100".' },
      },
      required: ['expression'],
    },
    async execute({ expression }: { expression: string }) {
      try {
        const math = await loadMath();
        const result = math.evaluate(expression);
        return result.toString();
      } catch {
        return `Error: invalid expression`;
      }
    },
  },
};
