import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { UUID } from 'node:crypto';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Index('idx_appearance_theme_active_unique', ['isActive'], { unique: true, where: '"isActive" = 1' })
@Index('idx_appearance_theme_marketplace_unique', ['marketplaceId'], { unique: true, where: '"marketplaceId" IS NOT NULL' })
export class AppearanceThemeEntity {
  static readonly DEFAULT_NAME = 'Lilka Default';

  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ nullable: true }, NullableUuidSchema)
  marketplaceId!: UUID | null;

  @ZodColumn({}, z.string().min(1).max(120))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  description!: string | null;

  @ZodColumn({ type: 'simple-json' }, z.record(z.string(), z.string()))
  tokens!: Record<string, string>;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.unknown()).nullable().optional())
  background!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.unknown()).nullable().optional())
  ui!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.unknown()).nullable().optional())
  editor!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.unknown()).nullable().optional())
  preview!: Record<string, unknown> | null;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isActive!: boolean;

  @CreateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  createdAt!: Date;

  @UpdateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  updatedAt!: Date;
}
