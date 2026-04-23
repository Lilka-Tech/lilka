import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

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
}
