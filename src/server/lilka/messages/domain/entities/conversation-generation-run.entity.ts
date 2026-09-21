import { CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { ConversationExecutorKind, ConversationGenerationStatus } from '../types/conversation-generation.types';

@Entity()
export class ConversationGenerationRunEntity {
  @PrimaryColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  conversationId!: UUID | null;

  @ManyToOne(() => ConversationEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversationId' })
  conversation?: Relation<ConversationEntity> | null;

  @ZodColumn({ type: 'varchar' }, UuidSchema)
  agentId!: UUID;

  @ZodColumn({ type: 'text' }, z.enum(['pending', 'running', 'waiting_input', 'completed', 'error', 'cancelled']))
  status!: ConversationGenerationStatus;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  error?: string | null;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  errorCode?: string | null;

  @ZodColumn({ type: 'boolean', default: false }, z.boolean())
  canResend!: boolean;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  interruptedBackend?: string | null;

  @ZodColumn({ type: 'integer', nullable: true }, z.number().int().nullable().optional())
  interruptionTimeoutMs?: number | null;

  @ZodColumn({ type: 'text', default: 'generative' }, z.enum(['closed', 'generative', 'external']).default('generative'))
  executorKind!: ConversationExecutorKind;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional()) effectivePolicyHash?: string | null;
  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional()) capabilitySetHash?: string | null;
  @ZodColumn({ type: 'integer', nullable: true }, z.number().int().nonnegative().nullable().optional()) policySnapshotVersion?: number | null;
  @ZodColumn({ type: 'integer', nullable: true }, z.number().int().nonnegative().nullable().optional()) checkpointVersion?: number | null;
  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional()) waitingRequestId?: string | null;
  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional()) checkpointId?: string | null;
  @ZodColumn({ type: 'integer', default: 0 }, z.number().int().nonnegative().default(0)) stepCount!: number;
  @ZodColumn({ type: 'integer', default: 0 }, z.number().int().nonnegative().default(0)) effectCount!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.unknown()).nullable().optional())
  closedCheckpoint?: Record<string, unknown> | null;

  @ZodColumn({ type: 'simple-json', default: '[]' }, z.array(z.record(z.string(), z.unknown())).default([]))
  closedTrace!: Array<Record<string, unknown>>;

  @ZodColumn({ type: 'text' }, z.string())
  startedAt!: string;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  completedAt?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
