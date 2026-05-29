import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class ImprovementProposalEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: UUID | null;

  @ZodColumn({ type: 'varchar' }, z.enum(ImprovementTargetType))
  targetType!: ImprovementTargetType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  targetId?: UUID | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  targetField?: string | null;

  @ZodColumn({}, z.string().min(1))
  title!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  rationale!: string;

  @ZodColumn({ type: 'simple-json' }, z.record(z.string(), z.unknown()))
  proposedChange!: Record<string, unknown>;

  @ZodColumn(
    { type: 'varchar', default: ImprovementProposalStatus.PENDING_REVIEW },
    z.enum(ImprovementProposalStatus).default(ImprovementProposalStatus.PENDING_REVIEW),
  )
  status!: ImprovementProposalStatus;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  signalId?: string | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
