import { Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { STEP_KINDS } from '@/server/shared/constants/step-kind.constants';
import type { StepMaxRetriesExceededPolicy, StepPreCheckConfig, StepStationConfig } from '@/server/shared/types/agency.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableNumberSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { type CurationStage, CurationStageSchema } from '../curation-stage';

export type { StepMaxRetriesExceededPolicy, StepPreCheckConfig, StepStationConfig };

export const StepPreCheckConfigSchema = z
  .object({
    mode: z.literal('auto').optional(),
    command: z.string().min(1).optional(),
    toolName: z.string().min(1).optional(),
    args: z.record(z.string(), z.unknown()).optional(),
    timeoutMs: z.number().int().min(1_000).max(1_800_000).optional(),
  })
  .strict()
  .refine((value) => value.mode === 'auto' || Boolean(value.command?.trim() || value.toolName?.trim()), {
    message: 'preCheck must define mode: "auto", command, or toolName.',
  });

export const StepStationConfigSchema = z
  .object({
    onMaxRetriesExceeded: z.enum(['fail', 'bypass']).optional(),
    preCheck: StepPreCheckConfigSchema.optional(),
  })
  .strict();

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

  @ZodColumn({ type: 'text', default: 'normal' }, z.enum(STEP_KINDS).default('normal'))
  stepKind!: (typeof STEP_KINDS)[number];

  @ZodColumn({ type: 'json', default: '[]' }, z.array(z.string().uuid()).default([]))
  allowedNextStepIds!: string[];

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  returnStepId?: UUID | null;

  @ZodColumn({ default: 3 }, z.number().int().min(0).default(3))
  maxRetries!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, StepStationConfigSchema.nullable().optional())
  stationConfig?: StepStationConfig | null;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, CurationStageSchema.nullable().optional())
  curationStage?: CurationStage | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  description?: string | null;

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

  @ZodColumn({ type: 'simple-json', nullable: true }, z.any().nullable().optional())
  executionContext?: {
    systemPrompt?: string;
    messages?: Array<{ role: string; content: string | unknown[] }>;
    tools?: Array<{ name: string; description: string; parameters: unknown }>;
    modelConfig?: Record<string, unknown>;
    timestamp?: string;
    modelInput?: {
      systemPrompt?: string;
      instructionContexts?: Array<{ source: string; content: string; private?: boolean }>;
      messages?: Array<{ role: string; content: string | unknown[]; reasoning?: string }>;
      tools?: Array<{ name: string; description: string; parameters: unknown }>;
      prompt?: Array<{ type: string; text: string }>;
    };
    requestMetadata?: Record<string, unknown>;
  } | null;
}
