import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { SkillGroupEntity } from './skill-group.entity';

type SkillFileRelation = {
  id: string;
  path: string;
  content: string;
  skill: unknown;
};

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

  @ManyToOne(() => SkillGroupEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'groupId' })
  group!: SkillGroupEntity | null;

  @OneToMany(
    'SkillFileEntity',
    'skill',
  )
  files?: Relation<SkillFileRelation[]>;

  /** @deprecated Legacy column. Will be removed once all skills are migrated to SkillFileEntity. */
  @Column({ type: 'text', nullable: true })
  promptTemplate?: string | null;
}
