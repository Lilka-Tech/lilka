import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { CreateAgencySchema, FullAgency } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';

@Entity()
export class AgencyVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  agencyId!: UUID;

  @ZodColumn({ default: 0 }, z.number().int().default(0))
  @ZodProperty(z.number().int())
  version!: number;

  @ZodColumn({ type: 'json' }, CreateAgencySchema)
  snapshotJson!: FullAgency;

  @ZodColumn({ default: false }, z.boolean().default(false))
  isCurrent!: boolean;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.versions,
    { nullable: true },
  )
  agency?: Relation<AgencyEntity> | null;
}
