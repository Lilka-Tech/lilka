import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { ConversationMessage } from '../types/conversation.type';

/**
 * Snapshot-based share link for a conversation. Opaque token (server-issued,
 * hashed at rest), mandatory TTL, immutable message snapshot. When the
 * original conversation is mutated (append/update/delete), the associated
 * shares are revoked via `revokedAt`. Viewer may fork into a new
 * conversation that starts from the snapshot.
 */
@Entity()
export class ConversationShareEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ unique: true })
  tokenHash!: string;

  @Index()
  @Column()
  conversationId!: string;

  @Column()
  title!: string;

  @Column({ type: 'varchar' })
  kind!: 'agent' | 'agency';

  @Column()
  targetId!: string;

  @Column({ type: 'simple-json' })
  messagesSnapshot!: ConversationMessage[];

  @Column({ type: 'datetime' })
  expiresAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  revokedAt?: Date | null;

  /** Hard cap de forks antes do share virar read-only. Default 10. */
  @Column('integer', { default: 10 })
  maxForks!: number;

  @Column('integer', { default: 0 })
  forkCount!: number;

  @CreateDateColumn()
  createdAt!: Date;
}
