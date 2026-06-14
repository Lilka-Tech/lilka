import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { DomainLanguageModelUsage, DomainProviderMetadata, MessageContentPart, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(MessageRole))
  role!: MessageRole;

  @ZodColumn({ type: 'simple-json' }, z.union([z.string(), z.array(z.object({ type: z.string() }).passthrough())]))
  content!: string | MessageContentPart[];

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  providerOptions?: DomainProviderMetadata | undefined;

  @ZodColumn(
    { type: 'simple-json', nullable: true },
    z
      .array(z.object({ type: z.string() }).passthrough())
      .nullable()
      .optional(),
  )
  streamParts?: StoredStreamPart[] | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  usage?: DomainLanguageModelUsage | null;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  finishReason?: string | null;

  @ZodColumn({ type: 'boolean', default: false }, z.boolean().default(false))
  contextExcluded!: boolean;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  contextExclusionReason?: string | null;

  @Column({ type: 'datetime', nullable: true })
  contextExcludedAt?: Date | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  providerMetadata?: DomainProviderMetadata | null;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  input?: string | null;

  @ZodColumn({ type: 'text', nullable: true }, z.string().nullable().optional())
  output?: string | null;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  conversationId?: UUID | null;

  @ManyToOne(
    () => ConversationEntity,
    (conversation) => conversation.messages,
    { nullable: true, onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'conversationId' })
  conversation?: Relation<ConversationEntity> | null;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  taskId?: UUID | null;

  @ManyToOne(() => TaskEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'taskId' })
  task?: Relation<TaskEntity> | null;

  @ZodColumn({ type: 'varchar', nullable: true }, UuidSchema.nullable().optional())
  stepId?: UUID | null;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'stepId' })
  step?: Relation<StepEntity> | null;

  @CreateDateColumn()
  createdAt!: Date;
}
