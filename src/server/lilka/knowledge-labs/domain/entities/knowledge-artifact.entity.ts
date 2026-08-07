import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { KnowledgeArtifactType } from '@/server/shared/enums/knowledge-labs/knowledge-artifact-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';
import { KnowledgeLabEntity } from './knowledge-lab.entity';

@Entity()
export class KnowledgeArtifactEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  labId!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(KnowledgeArtifactType))
  artifactType!: KnowledgeArtifactType;

  @ZodColumn({}, z.string().min(1))
  title!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  content!: string;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  sourceIds!: UUID[];

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(z.string()).default([]))
  citations!: string[];

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @ZodColumn({ type: 'varchar', default: 'draft' }, z.enum(['draft', 'published']).default('draft'))
  status!: 'draft' | 'published';

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  createdBy?: string | null;

  @ManyToOne(
    () => KnowledgeLabEntity,
    (lab) => lab.artifacts,
    { onDelete: 'CASCADE' },
  )
  lab!: Relation<KnowledgeLabEntity>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
