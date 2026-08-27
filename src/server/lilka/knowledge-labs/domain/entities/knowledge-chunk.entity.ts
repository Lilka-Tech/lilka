import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { KnowledgeChunkType } from '@/server/shared/enums/knowledge-labs/knowledge-chunk-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';
import { KnowledgeSourceEntity } from './knowledge-source.entity';

@Entity()
export class KnowledgeChunkEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  sourceId!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  labId!: UUID;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableStringSchema)
  sourceVersionId?: UUID | null;

  @ZodColumn({ type: 'varchar' }, z.enum(KnowledgeChunkType))
  chunkType!: KnowledgeChunkType;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  content!: string;

  @ZodColumn({ type: 'integer', default: 0 }, z.number().int().default(0))
  position!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(z.number()).nullable().optional())
  embedding?: number[] | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(z.string()).default([]))
  entities!: string[];

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  heading?: string | null;

  @ManyToOne(
    () => KnowledgeSourceEntity,
    (source) => source.chunks,
    { onDelete: 'CASCADE' },
  )
  source!: Relation<KnowledgeSourceEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
