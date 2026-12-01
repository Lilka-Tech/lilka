import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Durable conversation-processing event log. The service intentionally reads and
 * writes this table with bounded raw SQL; the entity exists so a fresh SQLite
 * installation gets the schema without a legacy migration seed.
 */
@Entity('conversation_processing_run')
@Index('IDX_conversation_processing_run_agency', ['agencyId', 'updatedAt'])
export class ConversationProcessingRunEntity {
  @PrimaryColumn()
  id!: string;

  @Column()
  agencyId!: string;

  @Column()
  conversationId!: string;

  @Column({ nullable: true })
  projectId?: string | null;

  @Column()
  sourceHash!: string;

  @Column()
  policyHash!: string;

  @Column({ type: 'text' })
  payload!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
