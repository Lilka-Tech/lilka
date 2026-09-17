import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import type { GuideAudience, GuideKind, GuideLoading, GuideMatchers, GuideSourceType } from '../guide.types';
import { AgentGuideBindingEntity } from './agent-guide-binding.entity';

@Entity()
@Index(['projectId', 'name'], { unique: true })
export class GuideEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) projectId!: string;
  @Column({ length: 200 }) name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ type: 'varchar' }) kind!: GuideKind;
  @Column({ type: 'varchar' }) sourceType!: GuideSourceType;
  @Column({ type: 'text', nullable: true }) sourcePath!: string | null;
  @Column({ type: 'text', nullable: true }) managedContent!: string | null;
  @Column({ type: 'varchar', default: 'on-demand' }) loading!: GuideLoading;
  @Column({ type: 'simple-json', default: '{}' }) matchers!: GuideMatchers;
  @Column({ default: true }) isPublic!: boolean;
  @Column({ type: 'varchar', default: 'all-project-agents' }) audience!: GuideAudience;
  @Column({ default: true }) isActive!: boolean;
  @Column({ default: false }) isProtected!: boolean;
  @Column({ type: 'varchar', default: '' }) contentHash!: string;
  @Column({ type: 'int', default: 1 }) version!: number;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
  @OneToMany(
    () => AgentGuideBindingEntity,
    (binding) => binding.guide,
  )
  bindings?: Relation<AgentGuideBindingEntity[]>;
}
