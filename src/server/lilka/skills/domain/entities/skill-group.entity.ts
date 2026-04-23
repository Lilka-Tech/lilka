import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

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
}
