import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { type AgencySnapshot, AgencySnapshotSchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity()
export class AgencyVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  agencyId!: UUID;

  @ZodColumn({ default: 0 }, z.number().int().default(0))
  version!: number;

  @ZodColumn({ type: 'json' }, AgencySnapshotSchema)
  snapshotJson!: AgencySnapshot;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isCurrent!: boolean;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.versions,
    { nullable: true, onDelete: 'CASCADE' },
  )
  agency?: Relation<AgencyEntity> | null;
}
