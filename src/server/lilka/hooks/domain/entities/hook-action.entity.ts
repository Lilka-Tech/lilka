import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import type { ActionFailurePolicy, HookActionConfig, HookCondition } from '@/server/shared/hooks';
import type { HookDefinitionEntity } from './hook-definition.entity';

@Entity()
@Index('IDX_hook_action_order', ['hookDefinitionId', 'order', 'id'])
export class HookActionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) hookDefinitionId!: string;
  @ManyToOne('HookDefinitionEntity', 'actions', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hookDefinitionId' })
  definition!: Relation<HookDefinitionEntity>;
  @Column({ type: 'varchar' }) kind!: HookActionConfig['kind'];
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @Column({ type: 'integer', default: 0 }) order!: number;
  /** Joins this step with the previous step in the same parallel group. */
  @Column({ type: 'boolean', default: false }) parallel!: boolean;
  @Column({ type: 'simple-json', nullable: true }) condition!: HookCondition | null;
  @Column({ type: 'simple-json' }) config!: HookActionConfig;
  @Column({ type: 'simple-json' }) failurePolicy!: ActionFailurePolicy;
  @Column({ type: 'integer', default: 1 }) revision!: number;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
