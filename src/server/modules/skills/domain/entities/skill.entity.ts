import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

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
}
