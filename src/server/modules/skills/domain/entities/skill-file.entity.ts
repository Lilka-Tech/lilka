import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SkillEntity } from './skill.entity';

@Entity()
export class SkillFileEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  path!: string;

  @Column('text')
  content!: string;

  @ManyToOne(() => SkillEntity, (skill) => skill.files, { onDelete: 'CASCADE' })
  skill!: SkillEntity;
}
