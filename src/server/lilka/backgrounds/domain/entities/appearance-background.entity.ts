import { CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import { AppearanceBackgroundDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Index('idx_appearance_background_active_unique', ['isActive'], { unique: true, where: '"isActive" = 1' })
@Index('idx_appearance_background_marketplace_unique', ['marketplaceId'], { unique: true, where: '"marketplaceId" IS NOT NULL' })
export class AppearanceBackgroundEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().min(1).nullable().optional())
  marketplaceId!: string | null;

  @ZodColumn({}, z.string().min(1).max(120))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  description!: string | null;

  @ZodColumn({ type: 'simple-json' }, AppearanceBackgroundDefinitionSchema)
  definition!: z.infer<typeof AppearanceBackgroundDefinitionSchema>;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  preview!: Record<string, unknown> | null;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isBuiltin!: boolean;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isActive!: boolean;

  @CreateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  createdAt!: Date;

  @UpdateDateColumn()
  @ZodProperty({ schema: z.coerce.date(), skip: ['create', 'update', 'patch', 'query'] })
  updatedAt!: Date;
}
