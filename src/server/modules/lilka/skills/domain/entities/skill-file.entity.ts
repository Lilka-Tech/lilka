import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { SkillEntity } from './skill.entity';

@Entity()
export class SkillFileEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  path!: string;

  @Column('text')
  content!: string;

  @ManyToOne('SkillEntity', 'files', { onDelete: 'CASCADE' })
  skill!: Relation<SkillEntity>;
}
