import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity()
@Unique(['checkpointId', 'ordinal'])
@Index(['sourceEventId'])
@Index(['sourceMessageId'])
export class ContextCheckpointSourceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() checkpointId!: string;
  @Column('integer') ordinal!: number;
  @Column() disposition!: 'compacted' | 'retained' | 'prior_checkpoint';
  @Column({ nullable: true }) sourceEventId?: string | null;
  @Column('integer', { nullable: true }) sourceExecutionSequence?: number | null;
  @Column({ nullable: true }) sourceMessageId?: string | null;
  @Column({ nullable: true }) sourcePartId?: string | null;
  @Column({ nullable: true }) sourceCheckpointId?: string | null;
  @Column({ nullable: true }) digest?: string | null;
  @Column('integer', { nullable: true }) tokenEstimate?: number | null;
}
