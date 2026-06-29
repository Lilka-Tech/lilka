import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryGeneratedColumn, ManyToOne, OneToMany, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { KnowledgeBaseEntity } from './knowledge-base.entity';
import { KnowledgeChunkEntity } from './knowledge-chunk.entity';

@Entity()
export class KnowledgeDocumentEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  knowledgeBaseId!: UUID;

  @ManyToOne(() => KnowledgeBaseEntity, (kb) => kb.documents, { onDelete: 'CASCADE' })
  knowledgeBase!: Relation<KnowledgeBaseEntity>;

  @ZodColumn({}, z.string().min(1))
  title!: string;

  @ZodColumn({ type: 'text' }, z.string())
  content!: string;

  @OneToMany(
    () => KnowledgeChunkEntity,
    (chunk) => chunk.document,
  )
  chunks!: Relation<KnowledgeChunkEntity>[];
}
