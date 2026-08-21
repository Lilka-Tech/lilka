import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceBundlePromotionMemberStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['promotionId', 'lineageId'], { unique: true })
@Index(['promotionId', 'status'])
export class WorkspaceBundlePromotionMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  promotionId!: string;

  @Column('text')
  lineageId!: string;

  @Column('text')
  revisionId!: string;

  @Column('text', { default: WorkspaceBundlePromotionMemberStatus.PENDING })
  status!: WorkspaceBundlePromotionMemberStatus;

  @Column('text', { nullable: true })
  promotedSha?: string | null;

  @Column('text', { nullable: true })
  error?: string | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
