import { Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class DecisionModelEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'varchar' }, z.enum(DecisionBackendKind))
  backendKind!: DecisionBackendKind;

  @ZodColumn({}, z.string().min(1))
  externalModelId!: string;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  supportsSpeculativeFanOut!: boolean;

  @ManyToOne(() => ProviderEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'providerId' })
  provider?: Relation<ProviderEntity> | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableStringSchema)
  providerId?: UUID | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  config?: Record<string, unknown> | null;
}
