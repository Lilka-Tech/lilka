import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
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

  @Column({ nullable: true })
  groupId!: string | null;

  @ManyToOne(
    () => SkillGroupEntity,
    (group) => group.skills,
    {
      nullable: true,
      onDelete: 'SET NULL',
    },
  )
  @JoinColumn({ name: 'groupId' })
  group!: SkillGroupEntity | null;

  /** @deprecated Legacy column. Will be removed once all skills are migrated to SkillFileEntity. */
  @Column({ type: 'text', nullable: true })
  promptTemplate?: string | null;

  @OneToMany(
    () => SkillFileEntity,
    (file) => file.skill,
    { cascade: true },
  )
  files!: SkillFileEntity[];
}
