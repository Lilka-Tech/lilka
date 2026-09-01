import { describe, expect, it } from 'bun:test';
import 'reflect-metadata';
import { getMetadataArgsStorage, PrimaryGeneratedColumn } from 'typeorm';
import { z } from 'zod';
import { createEntitySchemas, ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';

class BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(z.string().uuid())
  id!: string;
}

class ExampleEntity extends BaseEntity {
  @ZodColumn({ type: 'varchar' }, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string())
  note!: string | null;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean())
  enabled!: boolean;

  @ZodProperty({ schema: z.string(), skip: ['create'] })
  derived!: string;
}

describe('entity-zod compatibility', () => {
  const schemas = createEntitySchemas(ExampleEntity);

  it('preserves full, create, update, patch and query variants', () => {
    expect(schemas.full.parse({ id: crypto.randomUUID(), name: 'name', note: null, derived: 'value' }).enabled).toBe(true);
    expect(schemas.create.parse({ name: 'name', note: null })).toEqual({ name: 'name', note: null, enabled: true });
    expect(schemas.update.safeParse({ id: crypto.randomUUID(), name: 'changed' }).success).toBe(true);
    expect(schemas.update.safeParse({ name: 'missing id' }).success).toBe(false);
    expect(schemas.patch.parse({ name: 'changed' })).toEqual({ name: 'changed', enabled: true });
    expect(schemas.query.parse({ note: null })).toEqual({ note: null, enabled: true });
  });

  it('registers TypeORM columns through the primary TypeORM installation', () => {
    const columns = getMetadataArgsStorage()
      .columns.filter(({ target }) => target === ExampleEntity)
      .map(({ propertyName }) => propertyName);
    expect(columns).toEqual(expect.arrayContaining(['name', 'note', 'enabled']));
  });
});
