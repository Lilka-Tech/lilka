import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema } from '@/server/shared/zod/zod.schema';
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

  // Kept physically nullable during the compatibility window so TypeORM can
  // bootstrap old databases before the V2 backfill runs. The migration installs
  // database guards and all application contracts require this value.
  @ZodColumn({ type: 'uuid', nullable: true }, UuidSchema)
  projectId!: UUID;

  @ManyToOne(() => ProjectEntity, { onDelete: 'CASCADE' })
  project!: Relation<ProjectEntity>;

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
