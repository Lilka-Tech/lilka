import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { SkillFileEntity } from './skill-file.entity';

@Entity()
export class SkillEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column('text')
  promptTemplate!: string;

  @OneToMany(() => SkillFileEntity, (file) => file.skill, { cascade: true, eager: true })
  files!: SkillFileEntity[];
}
