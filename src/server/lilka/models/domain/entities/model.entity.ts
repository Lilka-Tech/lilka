import { Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { type CustomModelRouterConfig, CustomModelRouterConfigSchema } from '@/server/shared/types/custom-model-router';
import { type ExecutionBackendEntry, ExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableNumberSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';
import { MODEL_INTERACTION_KINDS, type ModelInteractionKind } from '@/shared/models/model-capabilities';

@Entity()
export class ModelEntity {
  /** Runtime-only identity of the explicitly selected provider credential. */
  credentialId?: string;
  /** Runtime-only concrete catalog used by read-only router readiness diagnostics. */
  routerParticipants?: ModelEntity[];
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ManyToOne(() => ProviderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'providerId' })
  provider!: Relation<ProviderEntity>;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'simple-json', nullable: true }, ExecutionSequenceSchema.nullable().optional())
  executionSequence?: ExecutionBackendEntry[] | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, CustomModelRouterConfigSchema.nullable().optional())
  routerConfig?: CustomModelRouterConfig | null;

  @ZodColumn({ type: 'varchar', default: 'generative' }, z.enum(MODEL_INTERACTION_KINDS).default('generative'))
  interactionKind!: ModelInteractionKind;

  @ZodColumn({ default: true }, z.boolean())
  supportsTools!: boolean;

  @ZodColumn({ default: true }, z.boolean())
  supportsStreaming!: boolean;

  @ZodColumn({ nullable: true }, z.number().nullable().optional())
  contextWindow?: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(z.string()).nullable().optional())
  inputModalities?: string[];

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(z.string()).nullable().optional())
  outputModalities?: string[];

  @ZodColumn({ default: false }, z.boolean().default(false))
  capabilitiesManualOverride!: boolean;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  pipelineTag?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  openRouterId?: string;

  @ZodColumn({ type: 'real', nullable: true }, NullableNumberSchema)
  pricePerMTokensIn?: number | null;

  @ZodColumn({ type: 'real', nullable: true }, NullableNumberSchema)
  pricePerMTokensOut?: number | null;

  @ZodColumn({ type: 'real', nullable: true }, NullableNumberSchema)
  pricePerMTokensCachedIn?: number | null;
}
