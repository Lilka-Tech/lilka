import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

@Entity('harness_projection_state')
@Unique(['projectId', 'resourcePath'])
@Index(['projectId', 'status'])
export class HarnessProjectionStateEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() resourcePath!: string;
  @Column() resourceType!: string;
  @Column({ length: 64, nullable: true }) appliedDigest!: string | null;
  @Column({ default: 'pending' }) status!: 'pending' | 'applied' | 'archived' | 'rejected' | 'error';
  @Column({ type: 'text', nullable: true }) lastError!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
