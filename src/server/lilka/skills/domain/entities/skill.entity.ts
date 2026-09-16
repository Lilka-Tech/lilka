import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { SkillFileEntity } from './skill-file.entity';
import { SkillGroupEntity } from './skill-group.entity';

@Entity()
export class SkillEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column({ type: 'varchar', default: 'local' })
  installationOrigin!: 'system' | 'downloaded' | 'local';

  @Column({ nullable: true })
  groupId!: string | null;

  @ManyToOne(() => SkillGroupEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'groupId' })
  group!: SkillGroupEntity | null;

  @OneToMany(
    () => SkillFileEntity,
    (file) => file.skill,
  )
  files?: Relation<SkillFileEntity[]>;

  /** @deprecated Legacy column. Will be removed once all skills are migrated to SkillFileEntity. */
  @Column({ type: 'text', nullable: true })
  promptTemplate?: string | null;

  @Column({ nullable: true })
  originCapabilityId?: string | null;

  @Column({ type: 'uuid', nullable: true })
  originProjectId?: string | null;

  /** Source skill for an independent project clone. Provenance only; never used for live inheritance. */
  @Column({ type: 'uuid', nullable: true })
  clonedFromSkillId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  clonedFromVersion?: string | null;

  @Column({ type: 'datetime', nullable: true })
  clonedAt?: Date | null;
}
