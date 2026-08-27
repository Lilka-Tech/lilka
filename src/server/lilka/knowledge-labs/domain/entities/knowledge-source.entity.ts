import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';
import { KnowledgeChunkEntity } from './knowledge-chunk.entity';
import { KnowledgeLabEntity } from './knowledge-lab.entity';

@Entity()
export class KnowledgeSourceEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  labId!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(KnowledgeSourceType))
  sourceType!: KnowledgeSourceType;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  uri?: string | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  content?: string | null;

  @ZodColumn({ type: 'varchar', default: KnowledgeSourceStatus.PENDING }, z.enum(KnowledgeSourceStatus).default(KnowledgeSourceStatus.PENDING))
  status!: KnowledgeSourceStatus;

  @ZodColumn({ type: 'varchar', nullable: true }, NullableStringSchema)
  mimeType?: string | null;

  @ZodColumn({ type: 'integer', default: 0 }, z.number().int().default(0))
  chunkCount!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  errorMessage?: string | null;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  contentHash?: string | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableStringSchema)
  publishedVersionId?: UUID | null;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  syncEnabled!: boolean;

  @ManyToOne(
    () => KnowledgeLabEntity,
    (lab) => lab.sources,
    { onDelete: 'CASCADE' },
  )
  lab!: Relation<KnowledgeLabEntity>;

  @OneToMany(
    () => KnowledgeChunkEntity,
    (chunk) => chunk.source,
  )
  chunks!: Relation<KnowledgeChunkEntity>[];

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
