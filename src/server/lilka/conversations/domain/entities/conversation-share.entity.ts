import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { ConversationMessage } from '../types/conversation.type';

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

  @Column('integer', { default: 10 })
  maxForks!: number;

  @Column('integer', { default: 0 })
  forkCount!: number;

  @CreateDateColumn()
  createdAt!: Date;
}
