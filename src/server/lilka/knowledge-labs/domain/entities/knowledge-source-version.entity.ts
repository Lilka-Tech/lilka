import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeSourceEntity } from './knowledge-source.entity';

export type KnowledgeVersionStatus = 'pending' | 'extracting' | 'indexing' | 'ready' | 'failed' | 'disabled';

@Entity()
@Index(['sourceId', 'contentHash'], { unique: true })
export class KnowledgeSourceVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column({ type: 'uuid' })
  sourceId!: UUID;
  @Column({ type: 'uuid', nullable: true })
  previousVersionId?: UUID | null;
  @Column({ type: 'varchar' })
  status!: KnowledgeVersionStatus;
  @Column({ type: 'varchar' })
  contentHash!: string;
  @Column({ type: 'varchar' })
  parser!: string;
  @Column({ type: 'varchar' })
  parserVersion!: string;
  @Column({ type: 'text', nullable: true })
  extractedContent?: string | null;
  @Column({ type: 'simple-json', nullable: true })
  metadata?: Record<string, unknown> | null;
  @Column({ type: 'text', nullable: true })
  errorMessage?: string | null;
  @Column({ type: 'varchar', nullable: true })
  createdBy?: string | null;

  @ManyToOne(() => KnowledgeSourceEntity, { onDelete: 'CASCADE' })
  source!: Relation<KnowledgeSourceEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
