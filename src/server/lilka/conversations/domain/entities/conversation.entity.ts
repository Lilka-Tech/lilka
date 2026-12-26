import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import type { ExecutionTargetRef } from '@/server/shared/types/execution-target.type';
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

  @Column({ type: 'boolean', default: false })
  settled!: boolean;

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

  /** When set, this conversation is a "side chat" derived from a parent chat.
   * Side chats hold a snapshot of the parent's context at creation time and are
   * hidden from the main conversation list; they are reachable only through the
   * parent chat's side-chats drawer. */
  @Column({ type: 'varchar', nullable: true })
  parentConversationId?: UUID | null;

  /** For a subagent (child conversation): whether it was created with access to
   * the parent's message history. When true, the parent transcript at creation
   * time is injected as hidden `sessionContext`; when false, only a minimal
   * framing note is injected. Fixed at creation; never toggled afterwards.
   * Defaults to true to preserve the legacy side-chat behavior. */
  @Column({ type: 'boolean', default: true })
  parentHistoryAccess!: boolean;

  /** True when this child conversation was spawned as an agent-delegated subagent
   * rather than manually created as a user side chat. */
  @Column({ type: 'boolean', default: false })
  isSubagent!: boolean;

  /** True when the user explicitly took control of a delegated subagent to steer it directly. */
  @Column({ type: 'boolean', default: false })
  userControlled!: boolean;

  @Column({ type: 'text', nullable: true })
  baselineSha?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  workspaceSelection?: WorkspaceSelection | null;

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

  /** Static context injected at session start; persists for the conversation lifetime. */
  @Column({ type: 'text', nullable: true })
  sessionContext?: string | null;

  /** Workspace path used when sessionContext was last resolved. */
  @Column({ type: 'text', nullable: true })
  sessionContextCwd?: string | null;

  /** Per-conversation ACP config option selections (model, effort, context, mode, …). Independent
   * from the agent's defaults so each chat keeps its own choices. */
  @Column({ type: 'simple-json', nullable: true })
  acpOptions?: Record<string, unknown> | null;

  /** Active per-conversation execution target override (account, model, or ACP harness/model). */
  @Column({ type: 'simple-json', nullable: true })
  activeExecutionOverride?: ExecutionTargetRef | null;

  /** Timeline markers for agent/model switches and other in-thread state changes. */
  @Column({ type: 'simple-json', nullable: true })
  transitionLog?: Record<string, unknown>[] | null;

  @CreateDateColumn()
  createdAt!: Date;

  /** Revision of shared metadata; private activity must not win a portable title/archive conflict. */
  @Column({ type: 'datetime', nullable: true })
  portableMetadataUpdatedAt?: Date | null;

  /** Last shared metadata observed/published by this installation. */
  @Column({ type: 'varchar', nullable: true })
  portableMetadataBaselineDigest?: string | null;

  @Column({ type: 'boolean', default: false })
  portableMetadataDirty!: boolean;

  /** Shared revision shown as a conflict; a subsequent public edit explicitly rebases on it. */
  @Column({ type: 'varchar', nullable: true })
  portableMetadataConflictDigest?: string | null;

  @UpdateDateColumn()
  updatedAt!: Date;
}
