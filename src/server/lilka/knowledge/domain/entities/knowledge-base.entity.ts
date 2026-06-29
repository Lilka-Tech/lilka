import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryGeneratedColumn, OneToMany, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { KnowledgeDocumentEntity } from './knowledge-document.entity';

@Entity()
export class KnowledgeBaseEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @OneToMany(
    () => KnowledgeDocumentEntity,
    (document) => document.knowledgeBase,
  )
  documents!: Relation<KnowledgeDocumentEntity>[];
}
