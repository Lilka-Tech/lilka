import { Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { z } from 'zod';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { FilesystemWatcherEntity } from '@/server/lilka/filesystem-watcher/domain/entities/filesystem-watcher.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { type ConversationProcessingPolicy, ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class AgencyEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @ZodColumn({ type: 'simple-json', nullable: true }, ConversationProcessingPolicySchema.nullable().optional())
  conversationProcessing?: ConversationProcessingPolicy | null;

  /**
   * Rename-proof marker binding this agency to a system behavior (e.g. `memory-extraction`,
   * `chronicle`). When set, the agency is owned by the Behaviors hub: it is hidden from
   * Workshop/participant pickers and blocked from ordinary edit/delete. Null for user-owned agencies.
   */
  @ZodColumn({ type: 'varchar', nullable: true }, NullableStringSchema)
  behaviorKey?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  outputPath?: string | null;

  @ZodColumn({ type: 'text', default: OutputFormat.MD }, z.enum(OutputFormat).default(OutputFormat.MD))
  outputFormat!: OutputFormat;

  @ZodColumn({ type: 'varchar', nullable: true }, NullableUuidSchema)
  parentAgencyId?: UUID | null;

  /** Owning project; nullable for backward compat with seeded/system agencies. */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  projectId?: UUID | null;

  /** Explicit default entrypoint for graph execution. */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  entryStepId?: UUID | null;

  /** When true (default), agency tasks prefer cloud execution unless the user chooses "Run locally". */
  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  cloudEnabled!: boolean;

  @ManyToOne(() => ProjectEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'projectId' })
  project?: Relation<ProjectEntity> | null;

  /** @deprecated Use `projectId` instead. Kept for migration compatibility. */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  originProjectId?: UUID | null;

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

  @OneToMany(
    () => AgencyVersionEntity,
    (version) => version.agency,
    {
      cascade: true,
      onDelete: 'CASCADE',
    },
  )
  versions!: Relation<AgencyVersionEntity[]>;

  @OneToMany(
    () => FilesystemWatcherEntity,
    (watcher) => watcher.agency,
    { cascade: true },
  )
  watchers!: Relation<FilesystemWatcherEntity[]>;
}
