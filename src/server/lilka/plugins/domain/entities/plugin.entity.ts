import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { NativePluginFormat, PluginScope, PluginStatus } from '../plugin.types';

@Entity('native_plugin')
@Index(['namespace'], { unique: true })
export class PluginEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() namespace!: string;
  @Column() name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'text' }) format!: NativePluginFormat;
  @Column({ type: 'text' }) scope!: PluginScope;
  @Column({ type: 'uuid', nullable: true }) projectId!: string | null;
  @Column({ type: 'text', default: 'review-required' }) status!: PluginStatus;
  @Column({ default: false }) trusted!: boolean;
  @Column({ type: 'text', nullable: true }) degradedReason!: string | null;
  @Column({ type: 'uuid', nullable: true }) activeVersionId!: string | null;
  @Column({ type: 'uuid', nullable: true }) pendingVersionId!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
