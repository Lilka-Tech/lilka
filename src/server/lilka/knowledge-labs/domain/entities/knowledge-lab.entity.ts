import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { KnowledgeArtifactEntity } from './knowledge-artifact.entity';
import { KnowledgeSourceEntity } from './knowledge-source.entity';

@Entity()
export class KnowledgeLabEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  description?: string | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  projectId?: UUID | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(z.string()).default([]))
  tags!: string[];

  @ZodColumn({ type: 'varchar', default: 'active' }, z.enum(['active', 'archived']).default('active'))
  status!: 'active' | 'archived';

  @OneToMany(
    () => KnowledgeSourceEntity,
    (source) => source.lab,
  )
  sources!: Relation<KnowledgeSourceEntity>[];

  @OneToMany(
    () => KnowledgeArtifactEntity,
    (artifact) => artifact.lab,
  )
  artifacts!: Relation<KnowledgeArtifactEntity>[];

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
