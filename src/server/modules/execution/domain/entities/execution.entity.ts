import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { CommandEntity } from '@/server/modules/commands/domain/entities/command.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/modules/tasks/domain/entities/task.entity';

@Entity()
export class ExecutionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  type!: 'agency' | 'step' | 'command' | 'raw' | 'subagent';

  @ManyToOne(() => AgencyEntity, { nullable: true })
  agency?: AgencyEntity;

  @ManyToOne(() => StepEntity, { nullable: true })
  step?: StepEntity;

  @ManyToOne(() => CommandEntity, { nullable: true })
  command?: CommandEntity;

  @ManyToOne(() => TaskEntity, { nullable: true })
  task?: TaskEntity;

  @Column('text', { nullable: true })
  input?: string;

  @Column('text', { nullable: true })
  output?: string;

  @CreateDateColumn()
  createdAt!: Date;
}
