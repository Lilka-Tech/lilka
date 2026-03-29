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

  /**
   * @deprecated Kept for backwards compatibility with the migration in SkillsRegistry.
   * The canonical content now lives in SkillFileEntity (SKILL.md).
   * Do not read or write this field directly — use SkillFileEntity instead.
   */
  @Column('text', { nullable: true, default: '' })
  promptTemplate!: string;

  @OneToMany(() => SkillFileEntity, (file) => file.skill, { cascade: true })
  files!: SkillFileEntity[];
}
