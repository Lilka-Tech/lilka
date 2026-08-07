import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class KnowledgeNoteEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  labId!: UUID;

  @ZodColumn({}, z.string().min(1))
  title!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  content!: string;

  @ZodColumn({ type: 'varchar', default: 'proposed' }, z.enum(['proposed', 'accepted', 'rejected']).default('proposed'))
  status!: 'proposed' | 'accepted' | 'rejected';

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  proposedBy?: string | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(UuidSchema).default([]))
  sourceIds!: UUID[];

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(z.string()).default([]))
  tags!: string[];

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
