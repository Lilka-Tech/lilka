import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { AgencyEntity } from '@/server/modules/lilka/agencies/domain/entities/agency.entity';
import { StepEntity } from '@/server/modules/lilka/steps/domain/entities/step.entity';
import { CommandEntity } from '@/server/modules/lilka/commands/domain/entities/command.entity';

export type TaskType = 'raw' | 'agency' | 'step' | 'command' | 'subagent';

@Entity()
export class TaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text', { default: 'raw' })
  type!: TaskType;

  @Column({ default: 'pending' })
  status!: 'pending' | 'running' | 'completed' | 'failed';

  @Column('text', { nullable: true })
  input!: string;

  @Column('text', { nullable: true })
  output?: string | null;

  @Column({ nullable: true })
  agencyId?: string | null;

  @ManyToOne(() => AgencyEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agencyId' })
  agency?: AgencyEntity | null;

  @Column({ nullable: true })
  stepId?: string | null;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stepId' })
  step?: StepEntity | null;

  @Column({ nullable: true })
  commandId?: string | null;

  @ManyToOne(() => CommandEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'commandId' })
  command?: CommandEntity | null;

  @Column({ nullable: true })
  targetStepId?: string;

  @Column({ nullable: true })
  dependsOnTaskId?: string;

  @Column('simple-array', { nullable: true })
  completedStepIds?: string[];

  @OneToMany('MessageEntity', 'task')
  messages!: any[];

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
