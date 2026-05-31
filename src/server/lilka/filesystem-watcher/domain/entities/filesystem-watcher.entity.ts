import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class FilesystemWatcherEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  watchedPath!: string | null;

  @ZodColumn({ type: 'text', default: 'temporary' }, z.string().min(1))
  scope!: string;

  @ZodColumn({ type: 'text', default: 'ui' }, z.string().min(1))
  purpose!: string;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean())
  isActive!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.watchers,
  )
  agency!: Relation<AgencyEntity>;
}
