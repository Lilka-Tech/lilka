import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod-compat';
import {
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';

const NullableStringSchema = z.string().nullable().optional();

// TODO: CHANGE EMOJI TO ICON AND ADD AGENCY IMAGE - AS NOTION HAS COVER FOR EACH PAGE
@Entity()
export class AgencyEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  emoji?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  outputPath?: string | null;

  @ZodColumn({ default: OutputFormat.MD }, z.enum(OutputFormat).default(OutputFormat.MD))
  outputFormat!: OutputFormat;

  @ZodColumn({ nullable: true }, UuidSchema.nullable().optional())
  parentAgencyId?: UUID | null;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.childAgencies,
    { nullable: true },
  )
  parentAgency?: Relation<AgencyEntity> | null;

  @OneToMany(
    () => AgencyEntity,
    (agency) => agency.parentAgency,
  )
  childAgencies!: Relation<AgencyEntity[]>;

  @OneToMany(
    () => StepEntity,
    (step) => step.agency,
    { cascade: true },
  )
  steps!: Relation<StepEntity[]>;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  triggerFolder?: string | null;
}