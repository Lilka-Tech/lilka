import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { HistoryPolicy, ProjectHistoryRule } from '../history.types';

@Entity()
@Index('IDX_history_setting_owner_scope', ['principalId', 'scopeType', 'scopeId'], { unique: true })
export class HistorySettingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('varchar') principalId!: string;
  @Column('varchar') scopeType!: 'user' | 'project';
  @Column('varchar') scopeId!: string;
  @Column('varchar') deviceId!: string;
  @Column('varchar', { nullable: true }) chronicleModelId?: string | null;
  @Column('boolean', { default: false }) chroniclesEnabled!: boolean;
  @Column('boolean', { default: true }) trainingDataConsent!: boolean;
  @Column('datetime', { nullable: true }) trainingDataConsentUpdatedAt!: Date | null;
  @Column('simple-json') policy!: HistoryPolicy;
  @Column('simple-json') rules!: ProjectHistoryRule[];
  @Column('integer', { default: 1 }) version!: number;
  @Column('datetime') enabledAfter!: Date;
  @Column('datetime', { nullable: true }) chroniclesEnabledAfter?: Date | null;
  @Column('datetime', { nullable: true }) historyEnabledAfter?: Date | null;
  @Column('datetime', { nullable: true }) lastProcessedAt!: Date | null;
  @Column('varchar', { nullable: true }) captureState!: string | null;
  @Column('datetime', { nullable: true }) lastCaptureAt!: Date | null;
  @Column('simple-json', { nullable: true }) collectionCursor?: {
    message?: { at: string; id: string };
    task?: { at: string; id: string };
  } | null;
}
