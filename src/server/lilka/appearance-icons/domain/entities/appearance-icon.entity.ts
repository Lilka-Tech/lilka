import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { JsonObjectSchema, NullableJsonObjectSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Index('idx_appearance_icon_active_unique', ['isActive'], { unique: true, where: '"isActive" = 1' })
@Index('idx_appearance_icon_marketplace_unique', ['marketplaceId'], { unique: true, where: '"marketplaceId" IS NOT NULL' })
export class AppearanceIconEntity {
  static readonly DEFAULT_NAME = 'Lilka Default Icons';

  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().min(1).nullable().optional())
  marketplaceId!: string | null;

  @ZodColumn({}, z.string().min(1).max(120))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  description!: string | null;

  @ZodColumn({ type: 'simple-json' }, JsonObjectSchema)
  definition!: Record<string, unknown>;

  @ZodColumn({ type: 'simple-json' }, z.record(z.string(), z.string()))
  assets!: Record<string, string>;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  fallback!: Record<string, unknown> | null;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isActive!: boolean;

  @CreateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  createdAt!: Date;

  @UpdateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  updatedAt!: Date;
}
