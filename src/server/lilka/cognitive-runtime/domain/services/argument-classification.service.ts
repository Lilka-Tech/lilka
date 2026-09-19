import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { ClassifiedParameter } from '../types/decision.types';

export class ArgumentClassificationService {
  classifyToolParameters(schema: ToolParametersSchema): ClassifiedParameter[] {
    const properties = (schema.properties ?? {}) as Record<string, unknown>;
    return Object.entries(properties).map(([name, node]) => this.classifyNode(name, node));
  }

  openRequiredParameters(schema: ToolParametersSchema): string[] {
    const classified = this.classifyToolParameters(schema);
    const required = Array.isArray(schema.required) ? schema.required : [];
    return required.filter((name): name is string => typeof name === 'string' && !classified.some((parameter) => parameter.name === name && parameter.closed));
  }

  isClosedParameter(schemaNode: unknown): boolean {
    return this.classifyNode('param', schemaNode).closed;
  }

  private closedValues(name: string, values: unknown[]): ClassifiedParameter {
    // Keep the original string-only shape for callers using the existing classification contract.
    return { name, closed: true, enumValues: values.map(String), ...(values.some((value) => typeof value !== 'string') ? { values } : {}) };
  }

  private classifyNode(name: string, node: unknown): ClassifiedParameter {
    if (!node || typeof node !== 'object') return { name, closed: false };
    const record = node as Record<string, unknown>;
    const values =
      this.literalValues(record) ?? this.literalAlternatives(record.oneOf) ?? this.literalAlternatives(record.anyOf) ?? this.boundedIntegers(record);
    if (values) return this.closedValues(name, values);
    // A finite subset is closed without materializing exponentially many combinations.
    // Its dedicated selector and the original JSON schema still validate each selected item.
    const maxItems = record.maxItems;
    const finiteArray =
      record.type === 'array' &&
      typeof maxItems === 'number' &&
      Number.isSafeInteger(maxItems) &&
      maxItems >= 0 &&
      maxItems <= 100 &&
      !Array.isArray(record.items) &&
      this.isClosedParameter(record.items);
    return { name, closed: finiteArray };
  }

  private literalAlternatives(oneOf: unknown): unknown[] | undefined {
    if (!Array.isArray(oneOf) || oneOf.length === 0) return undefined;
    const values = oneOf.map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).const : undefined));
    return values.every((value) => value !== undefined) ? values : undefined;
  }

  private boundedIntegers(record: Record<string, unknown>): number[] | undefined {
    if (record.type !== 'integer') return undefined;
    const minimum = this.integerMinimum(record);
    const maximum = this.integerMaximum(record);
    if (!this.isEnumerableIntegerRange(minimum, maximum)) return undefined;
    const multipleOf = record.multipleOf;
    if (!this.isValidMultiple(multipleOf)) return undefined;
    return Array.from({ length: maximum - minimum + 1 }, (_, index) => minimum + index).filter(
      (value) => multipleOf === undefined || Number.isInteger(value / multipleOf),
    );
  }

  private literalValues(record: Record<string, unknown>): unknown[] | undefined {
    if (record.const !== undefined) return [record.const];
    if (Array.isArray(record.enum) && record.enum.length > 0) return record.enum;
    if (record.type === 'null') return [null];
    if (record.type === 'boolean') return [true, false];
    return undefined;
  }

  private integerMinimum(record: Record<string, unknown>): number {
    return Math.max(
      typeof record.minimum === 'number' ? Math.ceil(record.minimum) : Number.NEGATIVE_INFINITY,
      typeof record.exclusiveMinimum === 'number' ? Math.floor(record.exclusiveMinimum) + 1 : Number.NEGATIVE_INFINITY,
    );
  }

  private integerMaximum(record: Record<string, unknown>): number {
    return Math.min(
      typeof record.maximum === 'number' ? Math.floor(record.maximum) : Number.POSITIVE_INFINITY,
      typeof record.exclusiveMaximum === 'number' ? Math.ceil(record.exclusiveMaximum) - 1 : Number.POSITIVE_INFINITY,
    );
  }

  private isEnumerableIntegerRange(minimum: number, maximum: number): boolean {
    return Number.isSafeInteger(minimum) && Number.isSafeInteger(maximum) && maximum >= minimum && maximum - minimum < 100;
  }

  private isValidMultiple(value: unknown): value is number | undefined {
    return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value > 0);
  }
}
