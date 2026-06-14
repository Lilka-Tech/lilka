import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Unique('UQ_improvement_policy_scope_target', ['scopeType', 'scopeId', 'targetType'])
export class ImprovementPolicyEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: UUID | null;

  @ZodColumn({ type: 'varchar', default: ImprovementTargetType.AGENT_PROMPT }, z.enum(ImprovementTargetType).default(ImprovementTargetType.AGENT_PROMPT))
  targetType!: ImprovementTargetType;

  @ZodColumn({ type: 'varchar', default: ImprovementPolicyMode.REQUEST_REVIEW }, z.enum(ImprovementPolicyMode).default(ImprovementPolicyMode.REQUEST_REVIEW))
  mode!: ImprovementPolicyMode;

  @ZodColumn({ type: 'int', nullable: true, default: 10 }, z.number().int().positive().nullable().optional().default(10))
  inactivityTimeoutMinutes?: number | null;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  evaluationCronExpression?: string | null;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  evaluationEnabled!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
