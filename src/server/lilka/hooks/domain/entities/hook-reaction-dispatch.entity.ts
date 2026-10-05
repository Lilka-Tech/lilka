import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export interface ReactionActionSnapshot {
  kind: 'memory-extraction';
  config: Record<string, unknown>;
  revision: number;
  engineRunId?: string;
  scope: { user: string; project: string; agent: string };
  target: { type: 'user' | 'project'; id: string };
}

@Entity()
@Index('UQ_hook_reaction_identity', ['hookExecutionId', 'actionId'], { unique: true })
export class HookReactionDispatchEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) hookExecutionId!: string;
  @Column({ type: 'varchar' }) actionId!: string;
  @Column({ type: 'simple-json', nullable: true }) actionSnapshot!: ReactionActionSnapshot | null;
  @Column({ type: 'varchar', default: 'pending' }) status!: 'pending' | 'running' | 'retry' | 'completed' | 'failed';
  @Column({ type: 'integer', default: 0 }) attempt!: number;
  @Column({ type: 'varchar', nullable: true }) claimedBy!: string | null;
  @Column({ type: 'datetime', nullable: true }) claimedAt!: Date | null;
  @Column({ type: 'varchar', nullable: true }) failureCode!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
