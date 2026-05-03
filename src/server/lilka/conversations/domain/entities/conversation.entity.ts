import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ConversationMessage } from '../dtos/conversation.dto';

export type ConversationKind = 'agent' | 'agency';
export type ConversationSurface = 'chat' | 'code' | 'cowork' | 'playground';

@Entity()
export class ConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  title!: string;

  @Column({ type: 'varchar' })
  kind!: ConversationKind;

  @Column({ type: 'varchar', default: 'chat' })
  surface!: ConversationSurface;

  @Column()
  targetId!: string;

  @Column({ type: 'simple-json', nullable: true })
  messages?: ConversationMessage[];

  @Column({ default: false })
  pinned!: boolean;

  @Column({ nullable: true })
  projectId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
