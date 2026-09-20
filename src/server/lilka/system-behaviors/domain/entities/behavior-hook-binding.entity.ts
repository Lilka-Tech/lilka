import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { BehaviorHookKey, HookHandler, LifecycleHookEvent } from '@/server/shared/types/lifecycle-hook';

@Entity()
@Index('UQ_behavior_hook_native', ['projectId', 'behaviorKey', 'nativeKey'], { unique: true, where: '"nativeKey" IS NOT NULL' })
export class BehaviorHookBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) projectId!: string;
  @Column({ type: 'varchar' }) behaviorKey!: BehaviorHookKey;
  @Column({ type: 'varchar' }) event!: LifecycleHookEvent;
  @Column({ type: 'varchar', default: 'native' }) kind!: 'native' | 'custom';
  @Column({ type: 'varchar', nullable: true }) nativeKey?: string | null;
  @Column({ type: 'varchar' }) name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'boolean', default: false }) enabled!: boolean;
  @Column({ type: 'varchar', nullable: true }) matcher?: string | null;
  @Column({ type: 'simple-json', default: '[]' }) handlers!: HookHandler[];
  @Column({ type: 'varchar', nullable: true }) cronExpression?: string | null;
  @Column({ type: 'varchar', nullable: true }) timezone?: string | null;
  @Column({ type: 'integer', default: 0 }) sortOrder!: number;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
