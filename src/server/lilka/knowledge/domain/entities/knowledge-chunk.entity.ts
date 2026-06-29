import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryGeneratedColumn, ManyToOne, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { KnowledgeDocumentEntity } from './knowledge-document.entity';

@Entity()
export class KnowledgeChunkEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  documentId!: UUID;

  @ManyToOne(() => KnowledgeDocumentEntity, (doc) => doc.chunks, { onDelete: 'CASCADE' })
  document!: Relation<KnowledgeDocumentEntity>;

  @ZodColumn({ type: 'text' }, z.string())
  content!: string;

  @ZodColumn({ type: 'simple-json' }, z.array(z.number()))
  embedding!: number[];
}
