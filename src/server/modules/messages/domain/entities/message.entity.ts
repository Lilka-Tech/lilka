import type { SharedV3ProviderOptions } from '@ai-sdk/provider';
import type { ContentPart } from 'ai';
import { ToolSet } from 'ai';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import type { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';

@Entity()
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  role!: 'user' | 'assistant' | 'system' | 'tool';

  @Column({ type: 'simple-json' })
  content!: string | ContentPart<ToolSet>[];

  @Column({ type: 'simple-json', nullable: true })
  providerOptions?: SharedV3ProviderOptions | undefined;

  @ManyToOne('ConversationEntity', (conversation: ConversationEntity) => conversation.messages)
  @JoinColumn({ name: 'conversationId' })
  conversation!: Relation<ConversationEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
