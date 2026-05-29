import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class ImprovementSignalEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(ImprovementSignalType))
  type!: ImprovementSignalType;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: UUID | null;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  content!: string;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  source?: string | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  conversationId?: UUID | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  messageId?: UUID | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  taskId?: UUID | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  stepId?: UUID | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @ZodColumn({ type: 'datetime', nullable: true }, z.coerce.date().nullable().optional())
  processedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}
