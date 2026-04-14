import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { SkillEntity } from './skill.entity';

@Entity('skill_groups')
export class SkillGroupEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column({ nullable: true })
  description!: string | null;

  @Column({ nullable: true })
  icon!: string | null;

  @OneToMany(
    () => SkillEntity,
    (skill) => skill.group,
  )
  skills!: SkillEntity[];
}
