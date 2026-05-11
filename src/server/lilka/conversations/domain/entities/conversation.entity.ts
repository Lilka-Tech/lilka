import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { UUID } from 'node:crypto';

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

  @OneToMany(
    () => MessageEntity,
    (message) => message.conversation,
    { cascade: ['insert'], onDelete: 'CASCADE' },
  )
  messages?: Relation<MessageEntity[]>;

  @Column({ nullable: true })
  projectId?: UUID | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
