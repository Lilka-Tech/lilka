import { CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { z } from 'zod';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity()
export class ConversationCompactionEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, UuidSchema)
  conversationId!: UUID;

  @ManyToOne(() => ConversationEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversationId' })
  conversation?: Relation<ConversationEntity>;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  summary!: string;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  coveredUntilMessageId?: UUID | null;

  @ZodColumn({ type: 'int', default: 0 }, z.number().int().nonnegative().default(0))
  sourceMessageCount!: number;

  @ZodColumn({ type: 'int', default: 0 }, z.number().int().nonnegative().default(0))
  sourceTokenEstimate!: number;

  @ZodColumn({ type: 'int', default: 0 }, z.number().int().nonnegative().default(0))
  summaryTokenEstimate!: number;

  @ZodColumn({ type: 'boolean', default: true }, z.boolean().default(true))
  active!: boolean;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  activeCheckpointId?: UUID | null;

  @ZodColumn({ type: 'int', nullable: true }, z.number().int().positive().nullable().optional())
  activeCheckpointVersion?: number | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
