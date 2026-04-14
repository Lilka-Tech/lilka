import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { ToolEntity } from './tool.entity';

@Entity('tool_groups')
export class ToolGroupEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column({ unique: true })
  slug!: string;

  @Column()
  description!: string;

  @Column({ nullable: true })
  icon!: string | null;

  @OneToMany(
    () => ToolEntity,
    (tool) => tool.group,
  )
  tools!: ToolEntity[];
}
