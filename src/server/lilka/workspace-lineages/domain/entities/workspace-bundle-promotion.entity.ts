import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceBundlePromotionStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['workspaceBundleId', 'createdAt'])
@Index(['revisionSetId'], { unique: true })
export class WorkspaceBundlePromotionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  workspaceBundleId!: string;

  @Column('text')
  revisionSetId!: string;

  @Column('text', { default: WorkspaceBundlePromotionStatus.PENDING })
  status!: WorkspaceBundlePromotionStatus;

  @Column('text', { nullable: true })
  error?: string | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
