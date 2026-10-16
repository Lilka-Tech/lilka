import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import type { HookCondition, HookDecisionPrelude, HookEventName } from '@/server/shared/hooks';
import type { HookActionEntity } from './hook-action.entity';

@Entity()
@Index('IDX_hook_definition_scope_event', ['ownerType', 'ownerId', 'event', 'resolution', 'order'])
export class HookDefinitionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) ownerType!: 'user' | 'project' | 'agent';
  @Column({ type: 'varchar' }) ownerId!: string;
  @Column({ type: 'varchar' }) event!: HookEventName;
  @Column({ type: 'varchar' }) resolution!: 'override' | 'compose';
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @Column({ type: 'integer', default: 0 }) order!: number;
  @Column({ type: 'simple-json', nullable: true }) condition!: HookCondition | null;
  @Column({ type: 'simple-json', nullable: true }) decisionPrelude!: HookDecisionPrelude | null;
  @Column({ type: 'integer', default: 1 }) revision!: number;
  @Column({ type: 'simple-json', nullable: true }) migrationSource!: { kind: string; id: string } | null;
  @OneToMany('HookActionEntity', 'definition', { cascade: true })
  actions!: Relation<HookActionEntity[]>;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
