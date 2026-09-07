import { Column, type ColumnOptions } from 'typeorm';
import { z } from 'zod';

type SchemaVariant = 'create' | 'update' | 'patch' | 'query' | 'full';
type Constructor<T = unknown> = new (...args: never[]) => T;

interface ValidationMetadata {
  propertyKey: string;
  zodSchema: z.ZodType;
  columnOptions?: ColumnOptions;
  skip?: SchemaVariant[];
}

interface ZodPropertyOptions {
  schema: z.ZodType;
  skip?: SchemaVariant[];
}

interface SchemaGenerationOptions {
  omitFromCreate?: string[];
  omitFromUpdate?: string[];
  transforms?: Record<string, (schema: z.ZodType) => z.ZodType>;
}

const metadataStore = new WeakMap<Function, ValidationMetadata[]>();

function metadataFor(entityClass: Function): ValidationMetadata[] {
  return metadataStore.get(entityClass) ?? [];
}

function addMetadata(entityClass: Function, metadata: ValidationMetadata): void {
  const existing = metadataFor(entityClass);
  if (existing.some(({ propertyKey }) => propertyKey === metadata.propertyKey)) {
    throw new Error(
      `Duplicate Zod decorator detected for property "${metadata.propertyKey}" in entity ${entityClass.name}. Multiple decorators on the same property are not supported.`,
    );
  }
  metadataStore.set(entityClass, [...existing, metadata]);
}

export function ZodColumn(columnOptions: ColumnOptions, zodSchema: z.ZodType): PropertyDecorator {
  return (target, propertyKey) => {
    Column(columnOptions)(target, propertyKey);
    addMetadata(target.constructor, { propertyKey: String(propertyKey), zodSchema, columnOptions });
  };
}

export function ZodProperty(schemaOrOptions: z.ZodType | ZodPropertyOptions): PropertyDecorator {
  return (target, propertyKey) => {
    const options = 'schema' in schemaOrOptions ? schemaOrOptions : { schema: schemaOrOptions };
    addMetadata(target.constructor, { propertyKey: String(propertyKey), zodSchema: options.schema, skip: options.skip });
  };
}

function allMetadata(entityClass: Constructor): ValidationMetadata[] {
  const metadata: ValidationMetadata[] = [];
  const seen = new Set<string>();
  let current: Function | null = entityClass;
  while (current && current !== Object && current !== Function) {
    for (const item of metadataFor(current)) {
      if (!seen.has(item.propertyKey)) {
        metadata.push(item);
        seen.add(item.propertyKey);
      }
    }
    current = Object.getPrototypeOf(current) as Function | null;
  }
  return metadata;
}

function schemaFor(entityClass: Constructor, variant: SchemaVariant, options: SchemaGenerationOptions, omitted: string[] = []) {
  const metadata = allMetadata(entityClass);
  if (metadata.length === 0) {
    throw new Error(`No Zod validation metadata found for entity ${entityClass.name}.`);
  }

  const shape: Record<string, z.ZodType> = {};
  for (const item of metadata) {
    if (omitted.includes(item.propertyKey) || item.skip?.includes(variant)) continue;
    let schema = options.transforms?.[item.propertyKey]?.(item.zodSchema) ?? item.zodSchema;
    if (item.columnOptions) {
      if (item.columnOptions.nullable && !item.zodSchema.isOptional() && !item.zodSchema.isNullable()) schema = schema.nullable();
      if (item.columnOptions.default !== undefined && item.zodSchema._def.type !== 'default') {
        schema = schema.default(item.columnOptions.default as never);
      }
    }
    // Zod 4 evaluates defaults inside optional fields. Partial operations must
    // short-circuit omitted input before the creation default can overwrite data.
    if (variant === 'patch' || variant === 'update' || variant === 'query') {
      schema = z.union([z.undefined(), schema]);
    }
    shape[item.propertyKey] = schema;
  }
  return z.object(shape);
}

export function createEntitySchemas<T>(entityClass: Constructor<T>, options: SchemaGenerationOptions = {}) {
  return {
    full: schemaFor(entityClass, 'full', options),
    create: schemaFor(entityClass, 'create', options, ['id', 'createdAt', 'updatedAt', 'deletedAt', ...(options.omitFromCreate ?? [])]),
    update: schemaFor(entityClass, 'update', options, options.omitFromUpdate ?? [])
      .partial()
      .required({ id: true }),
    patch: schemaFor(entityClass, 'patch', options).partial(),
    query: schemaFor(entityClass, 'query', options).partial(),
  };
}
