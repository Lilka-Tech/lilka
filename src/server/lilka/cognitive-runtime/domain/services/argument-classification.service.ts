import type { ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
import type { ClassifiedParameter } from '../types/decision.types';

export class ArgumentClassificationService {
  classifyToolParameters(schema: ToolParametersSchema): ClassifiedParameter[] {
    const properties = (schema.properties ?? {}) as Record<string, unknown>;
    return Object.entries(properties).map(([name, node]) => this.classifyNode(name, node));
  }

  isClosedParameter(schemaNode: unknown): boolean {
    return this.classifyNode('param', schemaNode).closed;
  }

  private classifyNode(name: string, node: unknown): ClassifiedParameter {
    if (!node || typeof node !== 'object') {
      return { name, closed: false };
    }

    const record = node as Record<string, unknown>;

    if (record.const !== undefined) {
      return { name, closed: true, enumValues: [String(record.const)] };
    }

    if (record.type === 'boolean') {
      return { name, closed: true, enumValues: ['true', 'false'] };
    }

    if (Array.isArray(record.enum) && record.enum.every((value) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')) {
      return {
        name,
        closed: true,
        enumValues: record.enum.map((value) => String(value)),
      };
    }

    if (Array.isArray(record.oneOf)) {
      const literals = record.oneOf
        .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).const : undefined))
        .filter((value): value is string | number | boolean => value !== undefined);
      if (literals.length === record.oneOf.length && literals.length > 0) {
        return { name, closed: true, enumValues: literals.map((value) => String(value)) };
      }
    }

    if (record.type === 'integer' || record.type === 'number') {
      const hasMin = record.minimum !== undefined || record.exclusiveMinimum !== undefined;
      const hasMax = record.maximum !== undefined || record.exclusiveMaximum !== undefined;
      if (hasMin && hasMax) {
        return { name, closed: true };
      }
    }

    return { name, closed: false };
  }
}
