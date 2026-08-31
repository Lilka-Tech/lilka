import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('native_plugin_requirement')
@Index(['projectId', 'requirementRef'], { unique: true })
export class PluginRequirementEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') projectId!: string;
  @Column() requirementRef!: string;
  @Column() format!: 'codex' | 'claude';
  @Column() version!: string;
  @Column({ length: 64 }) digest!: string;
  @Column({ type: 'simple-json', nullable: true }) source!: Record<string, unknown> | null;
  @Column({ type: 'simple-json', default: '[]' }) componentRefs!: string[];
  @Column({ type: 'simple-json', default: '[]' }) bindings!: Array<{ agentRef: string; componentRef: string }>;
  @Column({ default: 'unresolved' }) status!: 'resolved' | 'unresolved' | 'entitlement-required' | 'suspended' | 'digest-conflict' | 'trust-required';
  @Column({ type: 'uuid', nullable: true }) resolvedPluginId!: string | null;
  @Column({ type: 'text', nullable: true }) message!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
