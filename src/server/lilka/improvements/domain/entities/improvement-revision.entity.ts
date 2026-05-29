import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class ImprovementRevisionEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  proposalId?: UUID | null;

  @ZodColumn({ type: 'varchar' }, z.enum(ImprovementTargetType))
  targetType!: ImprovementTargetType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  targetId?: UUID | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  beforeSnapshot?: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  afterSnapshot?: Record<string, unknown> | null;

  @ZodColumn({}, z.enum(['auto', 'user']))
  appliedBy!: 'auto' | 'user';

  @ZodColumn({ nullable: true }, NullableStringSchema)
  source?: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
