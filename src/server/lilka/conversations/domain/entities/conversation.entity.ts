import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import type { UUID } from '@/server/shared/types/uuid';

@Entity()
export class ConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column()
  title!: string;

  @Column({ type: 'varchar' })
  kind!: ConversationKind;

  @Column({ type: 'varchar', default: ConversationSurface.CHAT })
  surface!: ConversationSurface;

  @Column({ type: 'varchar', nullable: true })
  targetId?: UUID | null;

  @Column({ type: 'varchar', nullable: true })
  targetName?: string | null;

  @Column({ type: 'boolean', default: false })
  pinned?: boolean;

  @Column({ type: 'boolean', default: false })
  archived?: boolean;

  @OneToMany(
    () => MessageEntity,
    (message) => message.conversation,
    {
      cascade: ['insert'],
      onDelete: 'CASCADE',
    },
  )
  messages?: Relation<MessageEntity[]>;

  @Column({ type: 'varchar', nullable: true })
  projectId?: UUID | null;

  @Column({ type: 'varchar', nullable: true })
  linkedTaskId?: UUID | null;

  @Column({ type: 'text', nullable: true })
  baselineSha?: string | null;

  /** Conversation-owned workspace. baselineSha remains readable for legacy rows. */
  @Column({ type: 'varchar', nullable: true })
  workspaceLineageId?: string | null;

  /** Composite workspace aggregate. workspaceLineageId remains for legacy/single-repo rows. */
  @Column({ type: 'varchar', nullable: true })
  workspaceBundleId?: string | null;

  /** Immutable root selection captured when the current conversation segment starts. */
  @Column({ type: 'simple-json', nullable: true })
  workspaceRootSelection?: Record<string, string> | null;

  /** TIG Root inherited at creation time. Existing conversations keep their original value. */
  @Column({ type: 'varchar', nullable: true })
  tigRootId?: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastMemoryExtractionAt?: Date | null;

  @Column({ type: 'varchar', default: MemoryExtractionStatus.IDLE })
  memoryExtractionStatus!: MemoryExtractionStatus;

  @Column({ type: 'datetime', nullable: true })
  memoryExtractionAttemptedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  memoryExtractionSourceUpdatedAt?: Date | null;

  @Column({ type: 'text', nullable: true })
  memoryExtractionError?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  memoryExtractionSummary?: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true })
  memoryExtractionPolicyVersion?: string | null;

  @Column({ type: 'varchar', nullable: true })
  memoryExtractionProfileId?: UUID | null;

  @Column({ type: 'integer', nullable: true })
  memoryExtractionProfileVersion?: number | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
