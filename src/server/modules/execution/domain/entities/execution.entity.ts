import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, RelationId } from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { CommandEntity } from '@/server/modules/commands/domain/entities/command.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/modules/tasks/domain/entities/task.entity';

export type ExecutionType = 'agency' | 'step' | 'command' | 'raw' | 'subagent';

@Entity()
export class ExecutionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  type!: ExecutionType;

  @ManyToOne(() => AgencyEntity, { nullable: true, onDelete: 'CASCADE' })
  agency?: AgencyEntity;

  @RelationId((e: ExecutionEntity) => e.agency)
  agencyId?: string;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'CASCADE' })
  step?: StepEntity;

  @RelationId((e: ExecutionEntity) => e.step)
  stepId?: string;

  @ManyToOne(() => CommandEntity, { nullable: true, onDelete: 'SET NULL' })
  command?: CommandEntity;

  @RelationId((e: ExecutionEntity) => e.command)
  commandId?: string;

  @ManyToOne(() => TaskEntity, { nullable: true, onDelete: 'CASCADE' })
  task?: TaskEntity;

  @RelationId((e: ExecutionEntity) => e.task)
  taskId?: string;

  @Column('text', { nullable: true })
  input?: string;

  @Column('text', { nullable: true })
  output?: string;

  @CreateDateColumn()
  createdAt!: Date;
}
