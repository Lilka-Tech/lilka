import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableNumberSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class StepEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  agencyId!: UUID;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.steps,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'agencyId' })
  agency!: Relation<AgencyEntity>;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  agentId?: UUID | null;

  @ManyToOne(() => AgentEntity, { nullable: true })
  @JoinColumn({ name: 'agentId' })
  agent?: Relation<AgentEntity> | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  subAgencyId?: UUID | null;

  @ManyToOne(() => AgencyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'subAgencyId' })
  subAgency?: Relation<AgencyEntity> | null;

  @ZodColumn({ nullable: true }, NullableNumberSchema)
  numberOfReexecutions?: number | null;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isQualityGate!: boolean;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  returnToStepId?: UUID | null;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'returnToStepId' })
  returnToStep?: Relation<StepEntity> | null;

  @ZodColumn({ default: 3 }, z.number().int().min(0).default(3))
  maxRetries!: number;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  description?: string | null;

  @ZodColumn({ default: 0 }, z.number().int().min(0).default(0))
  order!: number;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  parentId?: UUID | null;

  @ManyToOne(
    () => StepEntity,
    (step) => step.parallelChildren,
    { nullable: true },
  )
  @JoinColumn({ name: 'parentId' })
  parent?: Relation<StepEntity> | null;

  @OneToMany(
    () => StepEntity,
    (step) => step.parent,
    { cascade: true },
  )
  parallelChildren?: Relation<StepEntity[]>;
}
