import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { SkillEntity } from './skill.entity';
import { UUID } from 'node:crypto';

@Entity()
export class SkillFileEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column()
  path!: string;

  @Column('text')
  content!: string;

  @ManyToOne('SkillEntity', 'files', { onDelete: 'CASCADE' })
  skill!: Relation<SkillEntity>;
}
