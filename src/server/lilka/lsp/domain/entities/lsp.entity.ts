import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class LspEntity {
  @PrimaryColumn({ type: 'varchar' })
  @ZodProperty(z.string().min(1))
  languageId!: string;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  rootPath?: string | null;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  displayName?: string | null;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  command?: string | null;

  @ZodColumn({ type: 'simple-array', default: '' }, z.array(z.string()).default([]))
  args!: string[];

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.string()).nullable().optional())
  env?: Record<string, string> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  initializationOptions?: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.unknown().nullable().optional())
  payload?: unknown | null;

  static subscription(rootPath: string, languageId: string): LspEntity {
    const entity = new LspEntity();
    entity.rootPath = rootPath;
    entity.languageId = languageId;
    entity.args = [];
    entity.payload = null;

    return entity;
  }

  static config(
    languageId: string,
    displayName: string,
    command: string,
    args: string[] = [],
    env: Record<string, string> | null = null,
    initializationOptions: Record<string, unknown> | null = null,
  ): LspEntity {
    const entity = new LspEntity();
    entity.languageId = languageId;
    entity.displayName = displayName;
    entity.command = command;
    entity.args = args;
    entity.env = env;
    entity.initializationOptions = initializationOptions;
    entity.payload = null;

    return entity;
  }

  static message(languageId: string, payload: unknown): LspEntity {
    const entity = new LspEntity();
    entity.languageId = languageId;
    entity.args = [];
    entity.payload = payload;

    return entity;
  }
}
