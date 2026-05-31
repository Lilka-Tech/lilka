import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillEntity } from './skill.entity';

@Entity()
export class SkillFileEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column()
  path!: string;

  @Column('text')
  content!: string;

  @ManyToOne(
    () => SkillEntity,
    (skill) => skill.files,
    { onDelete: 'CASCADE' },
  )
  skill!: Relation<SkillEntity>;
}
