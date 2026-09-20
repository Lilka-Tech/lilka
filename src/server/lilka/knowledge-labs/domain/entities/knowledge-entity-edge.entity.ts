import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';

/**
 * Co-occurrence edge between two named entities within a Knowledge Lab. Derived from
 * `KnowledgeChunkEntity.entities`: two entities that appear in the same chunk form (or strengthen)
 * an edge. Edges are lab-scoped and rebuilt from the current published chunks, so they never drift
 * from source content. `sourceEntity` / `targetEntity` are stored in a canonical (sorted) order so
 * each undirected pair has exactly one row.
 */
@Entity()
@Index('IDX_knowledge_entity_edge_pair', ['labId', 'sourceEntity', 'targetEntity'], { unique: true })
@Index('IDX_knowledge_entity_edge_lab', ['labId'])
export class KnowledgeEntityEdgeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column({ type: 'uuid' })
  labId!: UUID;

  @Column({ type: 'varchar' })
  sourceEntity!: string;

  @Column({ type: 'varchar' })
  targetEntity!: string;

  /** Number of chunks in which the pair co-occurs; used as edge strength. */
  @Column({ type: 'integer', default: 1 })
  weight!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
