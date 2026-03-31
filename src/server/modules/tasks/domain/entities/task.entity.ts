import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';

@Entity()
export class TaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => AgencyEntity)
  agency!: AgencyEntity;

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

  @Column({ type: 'int', default: 0 })
  promptTokens!: number;

  @Column({ type: 'int', default: 0 })
  completionTokens!: number;

  @Column({ type: 'int', default: 0 })
  totalTokens!: number;

  @Column({ type: 'decimal', precision: 10, scale: 6, default: 0 })
  totalCost!: number;

  @CreateDateColumn()
  createdAt!: Date;
}
