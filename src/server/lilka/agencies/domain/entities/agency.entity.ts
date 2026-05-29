import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { FilesystemWatcherEntity } from '@/server/lilka/filesystem-watcher/domain/entities/filesystem-watcher.entity';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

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

  @ZodColumn({ type: 'text', default: OutputFormat.MD }, z.enum(OutputFormat).default(OutputFormat.MD))
  outputFormat!: OutputFormat;

  @ZodColumn({ type: 'varchar', nullable: true }, NullableUuidSchema)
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

  @OneToMany('StepEntity', (step: { agency: AgencyEntity }) => step.agency, { cascade: true })
  // biome-ignore lint/suspicious/noExplicitAny: String target avoids entity import cycles while preserving loaded relation arrays.
  steps!: Relation<any[]>;

  @OneToMany('AgencyVersionEntity', (agencyVersion: { agency: AgencyEntity }) => agencyVersion.agency, { cascade: true, onDelete: 'CASCADE' })
  // biome-ignore lint/suspicious/noExplicitAny: String target avoids entity import cycles while preserving loaded relation arrays.
  versions!: Relation<any[]>;

  @OneToMany(
    () => FilesystemWatcherEntity,
    (watcher) => watcher.agency,
    { cascade: true },
  )
  watchers!: Relation<FilesystemWatcherEntity[]>;
}
