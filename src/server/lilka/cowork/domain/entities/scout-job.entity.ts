import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ClassificationResult } from '../dtos/cowork.dto';

export type ScoutJobStatus = 'queued' | 'running' | 'completed' | 'failed';

@Entity()
@Index(['userProfileId', 'path'], { unique: true })
@Index(['status', 'nextRunAt', 'priority'])
export class ScoutJobEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  path!: string;

  @Column({ nullable: true })
  userProfileId?: string | null;

  @Column({ type: 'varchar', default: 'queued' })
  status!: ScoutJobStatus;

  @Column('integer', { default: 0 })
  attempts!: number;

  @Column('integer', { default: 0 })
  priority!: number;

  @Column({ type: 'datetime' })
  nextRunAt!: Date;

  @Column('simple-json', { nullable: true })
  classificationSnapshot?: ClassificationResult[] | null;

  @Column('text', { nullable: true })
  lastError?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
