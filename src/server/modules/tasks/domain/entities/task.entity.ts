import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
  RelationId,
} from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';

@Entity()
export class TaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => AgencyEntity)
  agency!: AgencyEntity;

  @RelationId((task: TaskEntity) => task.agency)
  agencyId!: string;

  @Column('text')
  input!: string;

  @Column({ nullable: true })
  targetStepId?: string;

  @Column({ nullable: true })
  dependsOnTaskId?: string;

  @Column('simple-array', { nullable: true })
  completedStepIds?: string[];

  @Column({ default: 'pending' })
  status!: 'pending' | 'running' | 'completed' | 'failed';

  @CreateDateColumn()
  createdAt!: Date;
}
