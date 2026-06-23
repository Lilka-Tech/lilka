import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ToolGroupEntity } from './tool-group.entity';

@Entity('tools')
export class ToolEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column()
  description!: string;

  @Column()
  source!: string;

  @Column({ type: 'simple-json' })
  parametersSchema!: Record<string, unknown>;

  @Column({ default: false })
  descriptionEdited!: boolean;

  @Column({ nullable: true })
  groupId!: string | null;

  @ManyToOne(() => ToolGroupEntity, { nullable: true })
  @JoinColumn({ name: 'groupId' })
  group!: ToolGroupEntity | null;
}
