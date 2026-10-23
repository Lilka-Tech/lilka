import { Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn, type Relation, RelationId } from 'typeorm';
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

  @Index('IDX_skill_file_entity_skillId')
  @ManyToOne(
    () => SkillEntity,
    (skill) => skill.files,
    { onDelete: 'CASCADE' },
  )
  skill!: Relation<SkillEntity>;

  @RelationId((file: SkillFileEntity) => file.skill)
  skillId!: UUID;
}
