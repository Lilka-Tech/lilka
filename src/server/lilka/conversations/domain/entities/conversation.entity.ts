import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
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

  @OneToMany('MessageEntity', 'conversation', { cascade: ['insert'], onDelete: 'CASCADE' })
  messages?: Relation<Array<{ createdAt: Date; conversation?: unknown }>>;

  @Column({ type: 'varchar', nullable: true })
  projectId?: UUID | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
