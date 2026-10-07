import { z } from 'zod';

/** Server-owned result channel. Assistant prose is never a publication. */
export type StructuredPublicationDefinition = {
  name: string;
  inputSchema: Record<string, unknown>;
  publish(value: unknown): Promise<void> | void;
  reject(error: string): void;
};
export class StructuredPublicationSession<T> {
  private value?: T;
  private count = 0;
  private failed = false;
  constructor(private readonly schema: z.ZodType<T>) {}
  definition(name: string): StructuredPublicationDefinition {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) throw new Error('Invalid publication tool name');
    return {
      name,
      inputSchema: z.toJSONSchema(this.schema),
      publish: (value) => {
        this.count++;
        if (this.count !== 1 || this.failed) {
          this.failed = true;
          throw new Error('Structured publication must occur exactly once');
        }
        try {
          this.value = this.schema.parse(value);
        } catch (error) {
          this.failed = true;
          throw error;
        }
      },
      reject: () => {
        this.failed = true;
      },
    };
  }
  read(): T {
    if (this.failed || this.count !== 1 || this.value === undefined) throw new Error('One valid structured publication is required');
    return this.value;
  }
}
