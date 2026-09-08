import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index('IDX_history_source_identity', ['principalId', 'deviceId', 'sourceKey'], { unique: true })
@Index('IDX_history_source_owner_time', ['principalId', 'observedAt'])
export class HistorySourceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('varchar') principalId!: string;
  @Column('varchar') deviceId!: string;
  @Column('varchar') sourceKey!: string;
  @Column('varchar') kind!: 'conversation' | 'execution' | 'computer-history' | 'chronicle';
  @Column('varchar', { nullable: true }) projectId!: string | null;
  @Column('integer') policyVersion!: number;
  @Column('varchar') hash!: string;
  @Column('varchar', { nullable: true }) textHash?: string | null;
  @Column('varchar', { nullable: true }) screenshotHash?: string | null;
  @Column('datetime') observedAt!: Date;
  @Column('varchar') localDate!: string;
  @Column('varchar') textPath!: string;
  @Column('varchar', { nullable: true }) screenshotPath!: string | null;
  @Column('integer') byteSize!: number;
  @Column('integer', { default: 0 }) screenshotBytes!: number;
  @Column('varchar', { default: 'available' }) state!: 'available' | 'expired' | 'deleted' | 'unavailable';
  @CreateDateColumn() createdAt!: Date;
}
