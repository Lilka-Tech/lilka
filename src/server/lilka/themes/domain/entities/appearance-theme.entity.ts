import { CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Index('idx_appearance_theme_active_unique', ['isActive'], { unique: true, where: '"isActive" = 1' })
@Index('idx_appearance_theme_marketplace_unique', ['marketplaceId'], { unique: true, where: '"marketplaceId" IS NOT NULL' })
export class AppearanceThemeEntity {
  static readonly DEFAULT_NAME = 'Lilka Default';
  static readonly LIGHT_NAME = 'Lilka Light';
  static readonly MEDIUM_LIGHT_NAME = 'Lilka Medium Light';
  static readonly SOLARIZED_NAME = 'Solarized';
  static readonly LEGACY_DARK_NAME = 'Lilka Dark';
  static readonly CLAUDE_CODE_DARK_NAME = 'Claude Code Dark';
  static readonly CLAUDE_CODE_LIGHT_NAME = 'Claude Code Light';

  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().min(1).nullable().optional())
  marketplaceId!: string | null;

  @ZodColumn({}, z.string().min(1).max(120))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  description!: string | null;

  @ZodColumn({ type: 'simple-json' }, z.record(z.string(), z.string()))
  tokens!: Record<string, string>;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  background!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  ui!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  editor!: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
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
