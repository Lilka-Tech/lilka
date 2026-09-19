import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { ClassifiedParameter } from '../types/decision.types';

export class ArgumentClassificationService {
  classifyToolParameters(schema: ToolParametersSchema): ClassifiedParameter[] {
    const properties = (schema.properties ?? {}) as Record<string, unknown>;
    return Object.entries(properties).map(([name, node]) => this.classifyNode(name, node));
  }

  isClosedParameter(schemaNode: unknown): boolean {
    return this.classifyNode('param', schemaNode).closed;
  }

  private closedValues(name: string, values: unknown[]): ClassifiedParameter {
    // Keep the original string-only shape for callers using the existing classification contract.
    return { name, closed: true, enumValues: values.map(String), ...(values.some((value) => typeof value !== 'string') ? { values } : {}) };
  }

  private classifyNode(name: string, node: unknown): ClassifiedParameter {
    if (!node || typeof node !== 'object') {
      return { name, closed: false };
    }

    const record = node as Record<string, unknown>;

    if (record.const !== undefined) {
      return this.closedValues(name, [record.const]);
    }

    if (Array.isArray(record.enum) && record.enum.length > 0) {
      return this.closedValues(name, record.enum);
    }

    if (record.type === 'boolean') {
      return this.closedValues(name, [true, false]);
    }

    const values = this.literalAlternatives(record.oneOf) ?? this.boundedIntegers(record);
    return values ? this.closedValues(name, values) : { name, closed: false };
  }

  private literalAlternatives(oneOf: unknown): unknown[] | undefined {
    if (!Array.isArray(oneOf) || oneOf.length === 0) return undefined;
    const values = oneOf.map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).const : undefined));
    return values.every((value) => value !== undefined) ? values : undefined;
  }

  private boundedIntegers(record: Record<string, unknown>): number[] | undefined {
    if (record.type !== 'integer') return undefined;
    const hasMin = record.minimum !== undefined || record.exclusiveMinimum !== undefined;
    const hasMax = record.maximum !== undefined || record.exclusiveMaximum !== undefined;
    if (!hasMin || !hasMax) return undefined;
    const minimum = typeof record.minimum === 'number' ? Math.ceil(record.minimum) : Math.floor(Number(record.exclusiveMinimum)) + 1;
    const maximum = typeof record.maximum === 'number' ? Math.floor(record.maximum) : Math.ceil(Number(record.exclusiveMaximum)) - 1;
    if (!Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum) || maximum < minimum || maximum - minimum >= 100) return undefined;
    return Array.from({ length: maximum - minimum + 1 }, (_, index) => minimum + index);
  }
}
